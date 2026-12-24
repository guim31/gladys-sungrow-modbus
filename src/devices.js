// -----------------------------------------------------------------------------
// The Gladys devices of a Sungrow installation, built from its layout, and
// their states, built from a reading.
//
// - The inverter: PV power, production today and in total (energy index),
//   power drawn from and fed into the grid and their lifetime indexes, house
//   consumption, inverter temperature and state. The grid features exist only
//   with a meter (always on a hybrid; on an SG, a meter wired to it).
// - The battery (hybrid SH with a battery): level, charging and discharging
//   power, energy charged and discharged (indexes), health, temperature.
//
// Every feature is a read-only measurement: the integration writes nothing to
// the inverter. External ids are built from the serial number and a stable
// key: never rename a key.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES as C,
  DEVICE_FEATURE_TYPES as T,
  DEVICE_FEATURE_UNITS as U,
  DEVICE_POLL_FREQUENCIES,
} from '@gladysassistant/integration-sdk';
import { DEVICE_NAMES, FEATURE_NAMES, pick, stateText } from './i18n.js';
import { stateName } from './sungrow.js';

export const INVERTER_TYPE = 'inverter';
export const BATTERY_TYPE = 'battery';

export const FEATURES = {
  pvPower: 'pv_power',
  productionToday: 'production_today',
  productionTotal: 'production_total',
  gridImportPower: 'grid_import_power',
  gridExportPower: 'grid_export_power',
  gridImportTotal: 'grid_import_total',
  gridExportTotal: 'grid_export_total',
  housePower: 'house_power',
  temperature: 'temperature',
  state: 'state',
};

export const BATTERY_FEATURES = {
  level: 'level',
  chargePower: 'charge_power',
  dischargePower: 'discharge_power',
  chargeTotal: 'charge_total',
  dischargeTotal: 'discharge_total',
  health: 'health',
  temperature: 'temperature',
};

/** Lifetime counters: never published lower than before (src/app.js). */
export const INDEX_KEYS = new Set([
  FEATURES.productionTotal,
  FEATURES.gridImportTotal,
  FEATURES.gridExportTotal,
  BATTERY_FEATURES.chargeTotal,
  BATTERY_FEATURES.dischargeTotal,
]);

// Display bounds (the core never applies them to the values). The largest
// hybrid is a 125 kW SH125CX, the largest SG a 350 kW utility inverter.
export const KIND = {
  power: { unit: U.WATT, min: 0, max: 400000 },
  dayEnergy: { unit: U.KILOWATT_HOUR, min: 0, max: 10000 },
  index: { unit: U.KILOWATT_HOUR, min: 0, max: 1000000000 },
  percent: { unit: U.PERCENT, min: 0, max: 100 },
  temperature: { unit: U.CELSIUS, min: -40, max: 120 },
  text: { min: 0, max: 0 },
};

const COUPLES = {
  productionPower: [C.ENERGY_PRODUCTION_SENSOR, T.ENERGY_PRODUCTION_SENSOR.POWER],
  productionToday: [C.ENERGY_PRODUCTION_SENSOR, T.ENERGY_PRODUCTION_SENSOR.DAILY_PRODUCTION],
  productionIndex: [C.ENERGY_PRODUCTION_SENSOR, T.ENERGY_PRODUCTION_SENSOR.INDEX],
  gridImportPower: [C.GRID_SENSOR, T.GRID_SENSOR.INPUT_POWER],
  gridExportPower: [C.GRID_SENSOR, T.GRID_SENSOR.OUTPUT_POWER],
  // The one consumption index: the energy taken from the grid, what the
  // supplier bills. The core derives its 30-minute consumption and its cost
  // from it, which feeds the Energy screens.
  gridImportIndex: [C.ENERGY_SENSOR, T.ENERGY_SENSOR.INDEX],
  gridExportIndex: [C.GRID_SENSOR, T.GRID_SENSOR.OUTPUT_INDEX],
  // House consumption measured by an inverter goes to energy-sensor (SDK).
  housePower: [C.ENERGY_SENSOR, T.ENERGY_SENSOR.POWER],
  temperature: [C.DEVICE_TEMPERATURE_SENSOR, T.SENSOR.DECIMAL],
  text: [C.TEXT, T.TEXT.TEXT],
  batteryLevel: [C.BATTERY_STORAGE, T.BATTERY_STORAGE.BATTERY_LEVEL],
  batteryCharge: [C.BATTERY_STORAGE, T.BATTERY_STORAGE.CHARGE_POWER],
  batteryDischarge: [C.BATTERY_STORAGE, T.BATTERY_STORAGE.DISCHARGE_POWER],
  batteryChargeIndex: [C.BATTERY_STORAGE, T.BATTERY_STORAGE.CHARGE_INDEX],
  batteryDischargeIndex: [C.BATTERY_STORAGE, T.BATTERY_STORAGE.DISCHARGE_INDEX],
  // State of health: the remaining life of a wear part, in percent.
  batteryHealth: [C.MAINTENANCE, T.MAINTENANCE.LIFE_REMAINING],
};

/** The platform id of the inverter: its serial number, or where it is when it has none. */
export function platformId(layout, config) {
  const serial = layout.identity.serial.replace(/[^A-Za-z0-9._-]/g, '');
  return (
    serial || `${config.host}-${config.port}-${config.unitId}`.replace(/[^A-Za-z0-9._-]/g, '_')
  );
}

export const inverterIds = (gladys, layout, config) =>
  gladys.externalIds(INVERTER_TYPE, platformId(layout, config));

export const batteryIds = (gladys, layout, config) =>
  gladys.externalIds(BATTERY_TYPE, platformId(layout, config));

/** The device name: "Sungrow SH10RT". */
export const deviceName = (layout) => `Sungrow ${layout.identity.model.replace(/^Sungrow /, '')}`;

/** The core polls only at its fixed frequencies, 60 s at most. */
export function pollFields(config) {
  const frequencies = Object.values(DEVICE_POLL_FREQUENCIES);
  return frequencies.includes(config.pollIntervalMs)
    ? { should_poll: true, poll_frequency: config.pollIntervalMs }
    : { should_poll: false };
}

function feature(ids, key, name, language, [category, type], kind) {
  return {
    name: pick(name, language),
    external_id: ids.feature(key),
    category,
    type,
    ...(kind.unit ? { unit: kind.unit } : {}),
    min: kind.min,
    max: kind.max,
    read_only: true,
    has_feedback: false,
    keep_history: kind !== KIND.text,
  };
}

export function buildInverter(gladys, layout, config) {
  const ids = inverterIds(gladys, layout, config);
  const { language } = config;
  const F = FEATURES;
  const N = FEATURE_NAMES;
  const features = [];
  const add = (key, name, couple, kind) =>
    features.push(feature(ids, key, name, language, couple, kind));

  add(F.pvPower, N.pvPower, COUPLES.productionPower, KIND.power);
  add(F.productionToday, N.productionToday, COUPLES.productionToday, KIND.dayEnergy);
  add(F.productionTotal, N.productionTotal, COUPLES.productionIndex, KIND.index);
  if (layout.has.grid) {
    add(F.gridImportPower, N.gridImportPower, COUPLES.gridImportPower, KIND.power);
    add(F.gridExportPower, N.gridExportPower, COUPLES.gridExportPower, KIND.power);
    add(F.gridImportTotal, N.gridImportTotal, COUPLES.gridImportIndex, KIND.index);
    add(F.gridExportTotal, N.gridExportTotal, COUPLES.gridExportIndex, KIND.index);
    add(F.housePower, N.housePower, COUPLES.housePower, KIND.power);
  }
  add(F.temperature, N.temperature, COUPLES.temperature, KIND.temperature);
  add(F.state, N.state, COUPLES.text, KIND.text);

  return {
    name: deviceName(layout),
    external_id: ids.device,
    ...pollFields(config),
    features,
  };
}

export function buildBattery(gladys, layout, config) {
  const ids = batteryIds(gladys, layout, config);
  const { language } = config;
  const F = BATTERY_FEATURES;
  const N = FEATURE_NAMES;
  const features = [];
  const add = (key, name, couple, kind) =>
    features.push(feature(ids, key, name, language, couple, kind));

  add(F.level, N.batteryLevel, COUPLES.batteryLevel, KIND.percent);
  add(F.chargePower, N.batteryCharge, COUPLES.batteryCharge, KIND.power);
  add(F.dischargePower, N.batteryDischarge, COUPLES.batteryDischarge, KIND.power);
  add(F.chargeTotal, N.batteryChargeTotal, COUPLES.batteryChargeIndex, KIND.index);
  add(F.dischargeTotal, N.batteryDischargeTotal, COUPLES.batteryDischargeIndex, KIND.index);
  add(F.health, N.batteryHealth, COUPLES.batteryHealth, KIND.percent);
  add(F.temperature, N.batteryTemperature, COUPLES.temperature, KIND.temperature);

  return {
    name: pick(DEVICE_NAMES.battery(deviceName(layout)), language),
    external_id: ids.device,
    ...pollFields(config),
    features,
  };
}

/** Every device of the installation: the inverter, and its battery when it has one. */
export function buildDevices(gladys, layout, config) {
  const devices = [buildInverter(gladys, layout, config)];
  if (layout.has.battery) {
    devices.push(buildBattery(gladys, layout, config));
  }
  return devices;
}

function round(value, digits) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor + 0; // + 0: no -0
}

/**
 * The states of every device, from a reading.
 * @param {object} gladys only for the external ids
 * @param {object} layout
 * @param {object} reading readValues()
 * @param {object} config
 * @returns {Array<{ device_feature_external_id, state?, text?, key }>} key: the feature key
 */
export function readingStates(gladys, layout, reading, config) {
  const known = new Set(
    buildDevices(gladys, layout, config).flatMap((device) =>
      device.features.map((f) => f.external_id),
    ),
  );
  const states = [];
  const numberOf = (ids) => (key, value, digits) => {
    const externalId = ids.feature(key);
    if (known.has(externalId) && value !== null && value !== undefined && Number.isFinite(value)) {
      states.push({ device_feature_external_id: externalId, state: round(value, digits) });
    }
  };

  const ids = inverterIds(gladys, layout, config);
  const number = numberOf(ids);
  const F = FEATURES;
  number(F.pvPower, reading.pvPower, 0);
  number(F.productionToday, reading.todayKwh, 1);
  // A lifetime counter at 0 is a glitch or no counter: never an index value.
  number(F.productionTotal, reading.totalKwh || null, 1);
  number(F.gridImportPower, reading.gridImportW, 0);
  number(F.gridExportPower, reading.gridExportW, 0);
  number(F.gridImportTotal, reading.importTotalKwh || null, 1);
  number(F.gridExportTotal, reading.exportTotalKwh || null, 1);
  number(F.housePower, reading.houseW, 0);
  number(F.temperature, reading.temperature, 1);
  if (reading.state !== null) {
    const externalId = ids.feature(F.state);
    if (known.has(externalId)) {
      states.push({
        device_feature_external_id: externalId,
        text: pick(stateText(stateName(reading.state), reading.state), config.language),
      });
    }
  }

  if (reading.battery) {
    const battery = numberOf(batteryIds(gladys, layout, config));
    const B = BATTERY_FEATURES;
    const r = reading.battery;
    battery(B.level, r.level, 1);
    battery(B.chargePower, r.chargeW, 0);
    battery(B.dischargePower, r.dischargeW, 0);
    battery(B.chargeTotal, r.chargeTotalKwh || null, 1);
    battery(B.dischargeTotal, r.dischargeTotalKwh || null, 1);
    battery(B.health, r.health, 1);
    battery(B.temperature, r.temperature, 1);
  }
  return states;
}
