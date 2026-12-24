// -----------------------------------------------------------------------------
// The Sungrow register map, read over Modbus TCP (input registers, function 4).
//
// Sungrow documents two maps: the "Communication Protocol of Residential
// Hybrid Inverter" (SH, with a battery) and the "Communication Protocol of PV
// Grid-Connected String Inverters" (SG, PV only). Both share the identity
// block and the PV block from 5000; the hybrid adds its energy block at 13000,
// the SG its meter block at 5083.
//
// Sungrow numbers its registers from 1: register 5000 of the documents is
// wire address 4999. Every address below is the WIRE address (the document's
// number minus one), as mkaiser/Sungrow-SHx-Inverter-Modbus-Home-Assistant
// (MIT) writes them, whose register map and published diagnoses of real
// inverters this file follows. 32-bit values come low word first.
//
// The protocol marks a missing value with 0xFFFF (U16), 0x7FFF (S16),
// 0xFFFFFFFF (U32) or 0x7FFFFFFF (S32, a meter that is not connected): such a
// value reads as null and is never published.
//
// Read per cycle: two requests on a hybrid (PV block, energy block), one to
// three on an SG (PV block, meter block when a meter answers, the precise
// lifetime counter when the inverter has it).
// -----------------------------------------------------------------------------

import { ModbusException } from './modbus.js';
import { HYBRID_MODELS, STRING_MODELS } from './models.js';

export const FAMILY = { hybrid: 'hybrid', string: 'string' };

/** Blocks of input registers, by wire address. */
export const BLOCKS = {
  identity: { address: 4989, count: 12 }, // serial number (10), device type code, nominal power
  hybridPv: { address: 5002, count: 19 }, // 5002-5020
  stringPv: { address: 5002, count: 36 }, // 5002-5037
  hybridEnergy: { address: 12999, count: 48 }, // 12999-13046
  stringMeter: { address: 5082, count: 18 }, // 5082-5099
  stringPreciseTotal: { address: 5143, count: 2 }, // 5143-5144
};

/** The wire address of each value used. */
export const REG = {
  serial: 4989,
  deviceType: 4999,
  nominalPower: 5000, // 0.1 kW
  dailyOutput: 5002, // SG: production today, 0.1 kWh
  totalOutput: 5003, // SG: lifetime production, kWh (U32)
  temperature: 5007, // 0.1 °C (S16)
  dcPower: 5016, // PV power, W (U32)
  acPower: 5030, // SG: AC output, W (U32)
  workState: 5037, // SG: work state
  // Hybrid energy block
  runningState: 12999,
  powerFlow: 13000, // bits: 0x02 charging, 0x04 discharging
  dailyPv: 13001, // 0.1 kWh
  totalPv: 13002, // 0.1 kWh (U32)
  loadPower: 13007, // W (S32)
  exportPower: 13009, // W (S32), positive while exporting
  batteryVoltage: 13019, // 0.1 V
  batteryPower: 13021, // W, a magnitude
  batteryLevel: 13022, // 0.1 %
  batteryHealth: 13023, // 0.1 %
  batteryTemperature: 13024, // 0.1 °C (S16)
  dailyDischarge: 13025, // 0.1 kWh
  totalDischarge: 13026, // 0.1 kWh (U32)
  dailyImport: 13035, // 0.1 kWh
  totalImport: 13036, // 0.1 kWh (U32)
  dailyCharge: 13039, // 0.1 kWh
  totalCharge: 13040, // 0.1 kWh (U32)
  dailyExport: 13044, // 0.1 kWh
  totalExport: 13045, // 0.1 kWh (U32)
  // SG meter block (only with a smart meter wired to the inverter)
  meterPower: 5082, // W (S32), positive while exporting
  meterDailyExport: 5092, // 0.1 kWh (U32)
  meterTotalExport: 5094, // 0.1 kWh (U32)
  meterDailyImport: 5096, // 0.1 kWh (U32)
  meterTotalImport: 5098, // 0.1 kWh (U32)
  preciseTotal: 5143, // SG: lifetime production, 0.1 kWh (U32)
};

const POWER_FLOW = { charging: 0x02, discharging: 0x04 };

/**
 * Running state (hybrid, 13000 of the document) and work state (SG, 5038),
 * by code. A WiNet-S re-encodes the hybrid's codes (0x0040 arrives as 0x0000,
 * 0x0080 as 0x8100), so both spellings are here. From mkaiser's
 * hybrid_inverter/derived.py RUNNING_STATES and the SG WORK_STATES.
 */
export const STATES = {
  0x0000: 'running',
  0x0040: 'running',
  0x0001: 'stop',
  0x8000: 'stop',
  0x0002: 'key_stop',
  0x1300: 'key_stop',
  0x0004: 'emergency_stop',
  0x1500: 'emergency_stop',
  0x0008: 'standby',
  0x1400: 'standby',
  0x0010: 'initial_standby',
  0x1200: 'initial_standby',
  0x0014: 'off_grid',
  0x1000: 'off_grid',
  0x0041: 'off_grid_charge',
  0x0020: 'starting',
  0x1600: 'starting',
  0x0080: 'derating',
  0x8100: 'derating',
  0x8200: 'dispatch',
  0x9100: 'warning',
  0x0100: 'fault',
  0x5500: 'fault',
  0x2500: 'communication_fault',
  0x0200: 'update_failed',
  0x0400: 'maintenance',
  0x0800: 'forced',
  0x1111: 'uninitialized',
  0x1700: 'afci_test',
  0x1900: 'safe_mode',
  0x2501: 'restarting',
  0x4000: 'external_ems',
  0x4001: 'emergency_charging',
  0x2000: 'open_loop',
  0x1800: 'station_building',
};

/** The states that mean the inverter is producing (or able to). */
export const PRODUCING_STATES = new Set(['running', 'derating', 'dispatch', 'warning']);
/** The states that fire the fault scene trigger. */
export const FAULT_STATES = new Set(['fault', 'communication_fault']);

/** Not a Sungrow inverter, or nothing behind the dongle. */
export class SungrowError extends Error {
  /** @param {'noInverter'} code */
  constructor(code, message) {
    super(message);
    this.name = 'SungrowError';
    this.code = code;
  }
}

// --- Decoding ----------------------------------------------------------------------

/** A block of words, read by wire address. */
export function block(start, words) {
  const at = (address) => {
    const word = words[address - start];
    return word === undefined || word === null ? null : word;
  };
  const u16 = (address) => {
    const w = at(address);
    return w === null || w === 0xffff ? null : w;
  };
  const s16 = (address) => {
    const w = at(address);
    if (w === null || w === 0x7fff) {
      return null;
    }
    return w > 0x7fff ? w - 0x10000 : w;
  };
  const raw32 = (address) => {
    const low = at(address);
    const high = at(address + 1);
    return low === null || high === null ? null : high * 0x10000 + low;
  };
  const u32 = (address) => {
    const v = raw32(address);
    return v === null || v === 0xffffffff ? null : v;
  };
  const s32 = (address) => {
    const v = raw32(address);
    if (v === null || v === 0x7fffffff) {
      return null;
    }
    return v > 0x7fffffff ? v - 0x100000000 : v;
  };
  const text = (address, count) => {
    const bytes = [];
    for (let i = 0; i < count; i += 1) {
      const w = at(address + i) ?? 0;
      bytes.push(w >> 8, w & 0xff);
    }
    return Buffer.from(bytes)
      .toString('latin1')
      .replace(/\0.*$/s, '')
      .replace(/[^\x20-\x7e]/g, '')
      .trim();
  };
  return { u16, s16, u32, s32, text };
}

/**
 * Plausibility ceilings of the lifetime counters, in kWh (mkaiser's model.py):
 * an SH-RS on SUNSTONE-H_B000.V002.P067 answers 0xFFFF for the high word of
 * its battery charge counter, 429 494 295.3 kWh, which no house reaches.
 */
export const COUNTER_CEILING_KWH = { hybrid: 1_000_000, string: 100_000_000 };

/** A lifetime counter (U32) in kWh, null beyond the ceiling of its family. */
function counter(b, address, factor, family) {
  const kwh = scaled(b.u32(address), factor);
  return kwh === null || kwh > COUNTER_CEILING_KWH[family] ? null : kwh;
}

/** A scaled value, without the float noise of the multiplication (452.40000000000003). */
const scaled = (value, factor) => (value === null ? null : Number((value * factor).toFixed(3)));

/**
 * The inverter temperature: an SG on standby, and some hybrids, park it at 0
 * while the power stage is off. 0.0 °C exactly with no PV power is no reading.
 */
const temperatureOf = (pv) => {
  const t = scaled(pv.s16(REG.temperature), 0.1);
  return t === 0 && !pv.u32(REG.dcPower) ? null : t;
};

async function readBlock(client, { address, count }) {
  return block(address, await client.read(address, count));
}

/** An optional block: null when the inverter refuses it (exception 2 or 3). */
async function tryBlock(client, spec) {
  try {
    return await readBlock(client, spec);
  } catch (err) {
    if (err instanceof ModbusException && (err.code === 2 || err.code === 3)) {
      return null;
    }
    throw err;
  }
}

/** Hybrid or string inverter, from the device type code. */
export function familyOf(code) {
  if (HYBRID_MODELS[code] !== undefined) {
    return FAMILY.hybrid;
  }
  if (STRING_MODELS[code] !== undefined) {
    return FAMILY.string;
  }
  // Codes not listed yet: every hybrid code so far is 0x0Dxx or 0x0Exx.
  return code >> 8 === 0x0d || code >> 8 === 0x0e ? FAMILY.hybrid : FAMILY.string;
}

/** The model name ("SH10RT"), or null for a code not listed. */
export const modelName = (code) => HYBRID_MODELS[code] ?? STRING_MODELS[code] ?? null;

/** Hex code as Sungrow writes it ("0x0E03"). */
export const codeText = (code) => `0x${code.toString(16).toUpperCase().padStart(4, '0')}`;

/** Battery power as a magnitude: some firmware writes it in two's complement. */
export function batteryMagnitude(raw) {
  if (raw === null) {
    return null;
  }
  return raw > 0x7fff ? 0x10000 - raw : raw;
}

// --- Readings ---------------------------------------------------------------------

/** Whether the energy block shows a battery: without one, 0 or 0xFFFF everywhere. */
function batteryPresent(energy) {
  const health = energy.u16(REG.batteryHealth);
  const voltage = energy.u16(REG.batteryVoltage);
  return (health !== null && health > 0 && health <= 1000) || (voltage !== null && voltage > 0);
}

function readHybrid(pv, energy, layout) {
  const flow = energy.u16(REG.powerFlow);
  const exportW = energy.s32(REG.exportPower);
  const loadW = energy.s32(REG.loadPower);
  const reading = {
    family: FAMILY.hybrid,
    state: energy.u16(REG.runningState),
    pvPower: pv.u32(REG.dcPower),
    temperature: temperatureOf(pv),
    todayKwh: scaled(energy.u16(REG.dailyPv), 0.1),
    totalKwh: counter(energy, REG.totalPv, 0.1, FAMILY.hybrid),
    gridExportW: exportW === null ? null : Math.max(exportW, 0),
    gridImportW: exportW === null ? null : Math.max(-exportW, 0),
    // A negative load (power flow bit 0x80) is no house consumption: not published.
    houseW: loadW === null || loadW < 0 ? null : loadW,
    importTotalKwh: counter(energy, REG.totalImport, 0.1, FAMILY.hybrid),
    exportTotalKwh: counter(energy, REG.totalExport, 0.1, FAMILY.hybrid),
    importTodayKwh: scaled(energy.u16(REG.dailyImport), 0.1),
    exportTodayKwh: scaled(energy.u16(REG.dailyExport), 0.1),
    battery: null,
    // What the inverter shows now: a battery or a meter that appears later
    // than the layout was found asks for a new scan (src/app.js).
    seen: { battery: batteryPresent(energy), grid: exportW !== null },
  };
  if (layout.has.battery) {
    const magnitude = batteryMagnitude(energy.u16(REG.batteryPower));
    const charging = flow !== null && (flow & POWER_FLOW.charging) !== 0;
    const discharging = flow !== null && (flow & POWER_FLOW.discharging) !== 0;
    const level = energy.u16(REG.batteryLevel);
    const health = energy.u16(REG.batteryHealth);
    reading.battery = {
      level: level === null || level > 1000 ? null : level / 10,
      // The power flow bits give the direction; neither bit: idle.
      chargeW: magnitude === null || flow === null ? null : charging ? magnitude : 0,
      dischargeW:
        magnitude === null || flow === null ? null : discharging && !charging ? magnitude : 0,
      health: health === null || health === 0 || health > 1000 ? null : health / 10,
      temperature: scaled(energy.s16(REG.batteryTemperature), 0.1),
      voltage: scaled(energy.u16(REG.batteryVoltage), 0.1),
      chargeTotalKwh: counter(energy, REG.totalCharge, 0.1, FAMILY.hybrid),
      dischargeTotalKwh: counter(energy, REG.totalDischarge, 0.1, FAMILY.hybrid),
      chargeTodayKwh: scaled(energy.u16(REG.dailyCharge), 0.1),
      dischargeTodayKwh: scaled(energy.u16(REG.dailyDischarge), 0.1),
    };
  }
  return reading;
}

function readString(pv, meter, precise) {
  const acPower = pv.u32(REG.acPower);
  const meterW = meter ? meter.s32(REG.meterPower) : null;
  return {
    family: FAMILY.string,
    state: pv.u16(REG.workState),
    pvPower: pv.u32(REG.dcPower),
    temperature: temperatureOf(pv),
    todayKwh: scaled(pv.u16(REG.dailyOutput), 0.1),
    totalKwh: precise
      ? counter(precise, REG.preciseTotal, 0.1, FAMILY.string)
      : counter(pv, REG.totalOutput, 1, FAMILY.string),
    gridExportW: meterW === null ? null : Math.max(meterW, 0),
    gridImportW: meterW === null ? null : Math.max(-meterW, 0),
    // The house takes what the inverter makes, minus what goes to the grid.
    houseW: meterW === null || acPower === null ? null : Math.max(acPower - meterW, 0),
    importTotalKwh: meter ? counter(meter, REG.meterTotalImport, 0.1, FAMILY.string) : null,
    exportTotalKwh: meter ? counter(meter, REG.meterTotalExport, 0.1, FAMILY.string) : null,
    importTodayKwh: meter ? scaled(meter.u32(REG.meterDailyImport), 0.1) : null,
    exportTodayKwh: meter ? scaled(meter.u32(REG.meterDailyExport), 0.1) : null,
    battery: null,
  };
}

/**
 * One reading of the inverter, from what its layout says it has.
 * @param {import('./modbus.js').ModbusClient} client
 * @param {object} layout scanLayout().layout
 */
export async function readValues(client, layout) {
  if (layout.family === FAMILY.hybrid) {
    const pv = await readBlock(client, BLOCKS.hybridPv);
    const energy = await readBlock(client, BLOCKS.hybridEnergy);
    return readHybrid(pv, energy, layout);
  }
  const pv = await readBlock(client, BLOCKS.stringPv);
  const meter = layout.has.grid ? await readBlock(client, BLOCKS.stringMeter) : null;
  const precise = layout.has.preciseTotal
    ? await readBlock(client, BLOCKS.stringPreciseTotal)
    : null;
  return readString(pv, meter, precise);
}

/**
 * Identify the inverter and find what it has (battery, meter), then read it.
 * @returns {Promise<{ layout: object, reading: object }>}
 */
export async function scanLayout(client) {
  let identity;
  try {
    identity = await readBlock(client, BLOCKS.identity);
  } catch (err) {
    if (err instanceof ModbusException && (err.code === 2 || err.code === 3)) {
      throw new SungrowError('noInverter', `No Sungrow identity block (${err.message})`);
    }
    throw err;
  }
  const code = identity.u16(REG.deviceType);
  if (code === null || code === 0) {
    throw new SungrowError('noInverter', 'No device type code: no inverter at this unit id');
  }
  const family = familyOf(code);
  const nominal = identity.u16(REG.nominalPower);
  const layout = {
    family,
    identity: {
      serial: identity.text(REG.serial, 10),
      typeCode: code,
      model: modelName(code) ?? `Sungrow ${codeText(code)}`,
      nominalW: nominal === null ? null : nominal * 100,
    },
    has: { battery: false, grid: false, preciseTotal: false },
  };

  if (family === FAMILY.hybrid) {
    const pv = await readBlock(client, BLOCKS.hybridPv);
    const energy = await readBlock(client, BLOCKS.hybridEnergy);
    // Without a battery the inverter answers 0 or 0xFFFF for its health and
    // voltage (diagnoses of SH10RT cluster slaves without one).
    layout.has.battery = batteryPresent(energy);
    // A hybrid always has its meter; 0x7FFFFFFF means it is disconnected.
    layout.has.grid = energy.s32(REG.exportPower) !== null;
    return { layout, reading: readHybrid(pv, energy, layout) };
  }

  const pv = await readBlock(client, BLOCKS.stringPv);
  const meter = await tryBlock(client, BLOCKS.stringMeter);
  // Without a meter an SG answers zeros: a meter has counted something.
  layout.has.grid =
    meter !== null &&
    [REG.meterTotalImport, REG.meterTotalExport].some((address) => (meter.u32(address) ?? 0) > 0);
  const precise = await tryBlock(client, BLOCKS.stringPreciseTotal);
  const preciseKwh = precise ? scaled(precise.u32(REG.preciseTotal), 0.1) : null;
  const wholeKwh = pv.u32(REG.totalOutput);
  // The precise counter must agree with the whole-kWh one (same lifetime).
  layout.has.preciseTotal =
    preciseKwh !== null &&
    wholeKwh !== null &&
    preciseKwh > 0 &&
    Math.abs(preciseKwh - wholeKwh) <= 2;
  return {
    layout,
    reading: readString(
      pv,
      layout.has.grid ? meter : null,
      layout.has.preciseTotal ? precise : null,
    ),
  };
}

/** The name of a state code ("running"), null when unknown. */
export const stateName = (code) => (code === null ? null : (STATES[code] ?? null));
