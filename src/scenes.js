// -----------------------------------------------------------------------------
// Scene action `read_inverter`: read the inverter now and hand its values to
// the next actions of the scene ({{...pv_power}}, {{...production_today}},
// {{...battery_level}}...), e.g. for a daily energy message at sunset. The
// device states hold the same values, but a scene cannot put the day's grid
// import or export in a message (they are not features), nor be sure a state
// is fresh: this action can.
//
// A reading younger than 10 s is reused (no second request). Every failure
// throws an ActionFailure, shown in red by Gladys.
// -----------------------------------------------------------------------------

import { ActionFailure, SCENE_ERRORS, pick, stateText } from './i18n.js';
import { PRODUCING_STATES, stateName } from './sungrow.js';

export const SCENE_ACTIONS_KEYS = { readInverter: 'read_inverter' };
export const FRESH_MS = 10 * 1000;

const watts = (value) => (value === null || value === undefined ? null : Math.round(value));
const kwh = (value) => (value === null || value === undefined ? null : Math.round(value * 10) / 10);

/**
 * @param {object} options
 * @param {() => object} options.config
 * @param {() => object} options.inverter the app's inverter access: { configured(), externalId(), fresh(maxAgeMs) }
 */
export function createSceneActions({ config, inverter }) {
  return {
    async [SCENE_ACTIONS_KEYS.readInverter](fields = {}) {
      const { language } = config();
      const access = inverter();
      if (!access.configured()) {
        throw new ActionFailure(SCENE_ERRORS.notConfigured);
      }
      const externalId = access.externalId();
      if (fields.device && externalId && fields.device !== externalId) {
        throw new ActionFailure(SCENE_ERRORS.unknownDevice);
      }
      // Throws an ActionFailure with the reason when the inverter does not answer.
      const reading = await access.fresh(FRESH_MS);
      const name = stateName(reading.state);
      const battery = reading.battery;
      return {
        pv_power: watts(reading.pvPower),
        production_today: kwh(reading.todayKwh),
        production_total: kwh(reading.totalKwh),
        grid_import_power: watts(reading.gridImportW),
        grid_export_power: watts(reading.gridExportW),
        grid_import_today: kwh(reading.importTodayKwh),
        grid_export_today: kwh(reading.exportTodayKwh),
        house_power: watts(reading.houseW),
        battery_level: battery?.level ?? null,
        battery_power: battery
          ? battery.chargeW === null || battery.dischargeW === null
            ? null
            : battery.chargeW - battery.dischargeW
          : null,
        state: reading.state === null ? '' : pick(stateText(name, reading.state), language),
        producing: PRODUCING_STATES.has(name) && (reading.pvPower ?? 0) > 0,
      };
    },
  };
}
