// -----------------------------------------------------------------------------
// Scene triggers: things that HAPPEN, worth more than a condition on a state.
//
// - `inverter_fault`: the inverter enters a fault state ("fault" or
//   "communication fault"). One scene event per new fault state, carrying its
//   key (to filter on) and its description in the configured language. The
//   same state fires at most once every 10 minutes, so a fault that comes and
//   goes does not flood scenes. (The state text feature changes too, but a
//   scene cannot tell "entered a fault" from "the text changed".)
// - `inverter_unreachable` / `inverter_reachable`: the inverter stopped
//   answering for three reads in a row, then answers again. A Sungrow and its
//   WiNet-S stay on the network at night, so silence means the network, the
//   dongle, or another Modbus client holding its few connections: worth a
//   notification.
//
// No fault event on the first reading after a start: nothing has changed yet,
// and a restart must not replay an old fault.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { FAULT_TEXTS, pick } from './i18n.js';

export const SCENE_TRIGGERS = {
  inverterFault: 'inverter_fault',
  inverterUnreachable: 'inverter_unreachable',
  inverterReachable: 'inverter_reachable',
};
export const SCENE_TRIGGER_KEYS = Object.values(SCENE_TRIGGERS);

export const EVENT_GAP_MS = 10 * 60 * 1000;
/** Failed reads in a row before the inverter is said unreachable. */
export const UNREACHABLE_AFTER = 3;

/**
 * @param {object} options
 * @param {object} options.gladys
 * @param {object} [options.logger]
 * @param {() => number} [options.now]
 */
export function createTriggerWatcher({
  gladys,
  logger = createLogger({ name: 'triggers' }),
  now = () => Date.now(),
}) {
  let known = null; // Set of active event keys, null before the first reading
  const lastFired = new Map();
  let failures = 0;
  let saidUnreachable = false;

  async function fire(key, data) {
    try {
      await gladys.publishSceneEvent(key, data);
    } catch (err) {
      logger.warn(`Scene event ${key} refused by Gladys (${err.message})`);
    }
  }

  return {
    /**
     * A reading arrived: fire the fault states that appeared.
     * @param {string} device the external id of the inverter device
     * @param {string[]} keys the active fault state keys (app.js faultKeys)
     * @param {string} language for the descriptions
     */
    async readingOk(device, keys, language) {
      failures = 0;
      if (saidUnreachable) {
        saidUnreachable = false;
        await fire(SCENE_TRIGGERS.inverterReachable, { device });
      }
      const previous = known;
      known = new Set(keys);
      if (previous === null) {
        return;
      }
      for (const key of keys) {
        if (previous.has(key)) {
          continue;
        }
        if (now() - (lastFired.get(key) ?? -Infinity) < EVENT_GAP_MS) {
          logger.debug(`Inverter fault ${key} again: scene event skipped (too soon)`);
          continue;
        }
        lastFired.set(key, now());
        logger.warn(`Inverter fault: ${key}`);
        await fire(SCENE_TRIGGERS.inverterFault, {
          device,
          event: key,
          description: pick(FAULT_TEXTS[key], language),
        });
      }
    },

    /**
     * A read failed.
     * @param {string|null} device the external id, null when the inverter was never read
     * @param {string} reason the message, in the configured language
     */
    async readingFailed(device, reason) {
      failures += 1;
      if (device && !saidUnreachable && failures >= UNREACHABLE_AFTER) {
        saidUnreachable = true;
        await fire(SCENE_TRIGGERS.inverterUnreachable, { device, reason: reason.slice(0, 1000) });
      }
    },

    /** Another inverter was configured: forget everything. */
    reset() {
      known = null;
      lastFired.clear();
      failures = 0;
      saidUnreachable = false;
    },
  };
}
