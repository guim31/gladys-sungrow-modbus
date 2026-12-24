// -----------------------------------------------------------------------------
// The integration, wired to a Gladys client (the SDK's GladysIntegration, or
// its fake Gladys in the tests).
//
// Life of the integration:
// 1. On connection and on every configuration change: the devices kept in
//    /data are published at once, then the inverter is identified (device
//    type code, battery, meter) and the devices published again.
// 2. Every refresh interval (10 s to 5 min), the container's own timer reads
//    the inverter: two or three Modbus requests, then the states that
//    changed, the scene events, the widget nudge. Gladys's onPoll is only a
//    fallback, skipped when the timer just ran (GladysAssistant/Gladys#3198:
//    a device created without should_poll is never polled by Gladys 5.2).
// 3. Only devices the user added are read on the timer; before that, nothing
//    is read except for the widget, the discovery and the actions.
// 4. One Modbus connection, kept open: a Sungrow takes very few clients.
//
// Logs: info for the life cycle only (start, inverter found, lost and back,
// one line per user action); a normal cycle writes debug lines only.
// -----------------------------------------------------------------------------

import { DEVICE_TRANSPORTS, createLogger } from '@gladysassistant/integration-sdk';
import { DEFAULT_CONFIG, isConfigured, normalizeConfig, sameTarget } from './config.js';
import {
  BATTERY_FEATURES,
  FEATURES,
  INDEX_KEYS,
  batteryIds,
  buildDevices,
  inverterIds,
  readingStates,
} from './devices.js';
import { ActionFailure, MESSAGES, pick, stateText } from './i18n.js';
import { createIssueLog } from './issues.js';
import { ModbusClient, ModbusConnectionError, ModbusException } from './modbus.js';
import { createSceneActions } from './scenes.js';
import { FAULT_STATES, SungrowError, readValues, scanLayout, stateName } from './sungrow.js';
import { createTriggerWatcher } from './triggers.js';
import { WIDGET_KEY, buildContent, noDataContent, notConfiguredContent } from './widgets.js';

export const ACTIONS = { testConnection: 'test_connection' };
export const WIDGETS = [WIDGET_KEY];
export const HEARTBEAT_MS = 6 * 60 * 60 * 1000;
const STORE_KEY = 'inverter';
// The widget content follows the states: one nudge a minute at most.
const WIDGET_NUDGE_MS = 60 * 1000;
const RESCAN_GAP_MS = 60 * 60 * 1000;

/** The fault states active in a reading (scene trigger keys). */
export function faultKeys(reading) {
  const name = stateName(reading.state);
  return FAULT_STATES.has(name) ? [name] : [];
}

/**
 * The multi-language reason of a failed exchange with the inverter.
 * @param {Error} err
 * @param {number} [unitId] the configured unit id
 */
export function failureMessage(err, unitId = 1) {
  if (err instanceof ModbusConnectionError) {
    switch (err.reason) {
      case 'refused':
        return MESSAGES.refused;
      case 'timeout':
        return MESSAGES.timeout;
      case 'reset':
        return MESSAGES.reset;
      case 'garbled':
        return MESSAGES.garbled;
      default:
        return MESSAGES.unreachable(err.cause?.code ?? err.message);
    }
  }
  if (err instanceof ModbusException) {
    // 10/11: the dongle answered, but nothing behind it at that unit id.
    return err.code === 10 || err.code === 11
      ? MESSAGES.wrongUnit(unitId)
      : MESSAGES.modbusError(err.message);
  }
  if (err instanceof SungrowError) {
    return MESSAGES.wrongUnit(unitId);
  }
  return MESSAGES.unreachable(err.message);
}

/**
 * @param {object} options
 * @param {object} options.gladys GladysIntegration or the SDK's fake Gladys
 * @param {{ read: Function, write: Function }} options.store /data
 * @param {(options: object) => ModbusClient} [options.createClient]
 * @param {object} [options.logger]
 * @param {() => number} [options.now]
 * @param {boolean} [options.timers] run the refresh timer (tests may drive cycles by hand)
 * @param {string} [options.timeZone] defaults to TZ
 * @param {{ set: Function, clear: Function }} [options.clock] the refresh timer functions
 */
export function createApp({
  gladys,
  store,
  createClient = (options) => new ModbusClient(options),
  logger = createLogger({ name: 'sungrow' }),
  now = () => Date.now(),
  timers = true,
  timeZone = process.env.TZ || undefined,
  clock = { set: setTimeout, clear: clearTimeout },
}) {
  const issues = createIssueLog(logger);
  const triggers = createTriggerWatcher({ gladys, logger, now });

  let config = normalizeConfig(DEFAULT_CONFIG);
  let client = null;
  let layout = null;
  let reading = null;
  let indexFloor = new Map(); // external id -> last lifetime counter published
  let reachable = null; // null: not tried yet
  let failure = null; // multi-language reason of the last failure
  let lastAttemptAt = -Infinity;
  let publishError = null;
  let lastStatus = null;
  let lastNudgeAt = -Infinity;
  let lastRescanAt = -Infinity;
  let timer = null;
  let stopped = false;
  let running = null; // the read in progress
  let runningFor = null; // { generation, rescan } of that read
  let generation = 0; // bumped on every configuration change

  const where = () => `${config.host}:${config.port}`;
  const ids = () => (layout ? inverterIds(gladys, layout, config) : null);
  const deviceId = () => ids()?.device ?? null;
  /** The external ids of the devices of the installation (inverter, battery). */
  const deviceIds = () =>
    layout
      ? [deviceId(), ...(layout.has.battery ? [batteryIds(gladys, layout, config).device] : [])]
      : [];

  /** The devices as Gladys has them (none until the user adds them), and their features. */
  function createdOnGladys() {
    const wanted = new Set(deviceIds());
    const devices = (gladys.devices ?? []).filter((entry) => wanted.has(entry.external_id));
    return {
      devices,
      device: devices.find((entry) => entry.external_id === deviceId()) ?? null,
      features: new Set(devices.flatMap((d) => (d.features ?? []).map((f) => f.external_id))),
    };
  }

  /** External ids of the lifetime counters, which never go down. */
  function indexIds() {
    if (!layout) {
      return new Set();
    }
    const inverter = inverterIds(gladys, layout, config);
    const battery = batteryIds(gladys, layout, config);
    return new Set([
      ...[...INDEX_KEYS].filter((k) => Object.values(FEATURES).includes(k)).map(inverter.feature),
      ...[...INDEX_KEYS]
        .filter((k) => Object.values(BATTERY_FEATURES).includes(k))
        .map(battery.feature),
    ]);
  }

  // --- Connection status ----------------------------------------------------------

  function currentStatus() {
    if (!isConfigured(config)) {
      return {
        connected: false,
        message: config.invalidHost ? MESSAGES.invalidHost : MESSAGES.notConfigured,
      };
    }
    if (publishError) {
      return { connected: false, message: MESSAGES.publishFailed(publishError) };
    }
    if (failure) {
      return { connected: false, message: failure };
    }
    return reachable === true ? { connected: true } : null;
  }

  async function refreshStatus() {
    const status = currentStatus();
    const key = JSON.stringify(status);
    if (!status || key === lastStatus) {
      return;
    }
    lastStatus = key;
    await gladys.setConnectionStatus(status.connected, status.message).catch((err) => {
      logger.debug(`Connection status not sent (${err.message})`);
    });
  }

  async function publishTransport(transport) {
    const { devices } = createdOnGladys();
    if (devices.length === 0) {
      return;
    }
    await gladys
      .publishTransports(devices.map((device) => ({ external_id: device.external_id, transport })))
      .catch((err) => logger.debug(`Transport badge not sent (${err.message})`));
  }

  // --- Device, states, widget -------------------------------------------------------

  async function publishDevice() {
    if (!layout) {
      return;
    }
    try {
      await gladys.publishDiscoveredDevices(buildDevices(gladys, layout, config));
      issues.ok('publish', 'Device accepted by Gladys again');
      publishError = null;
    } catch (err) {
      issues.fail('publish', `Gladys refused the device (${err.message})`);
      publishError = err.message;
    }
    await refreshStatus();
  }

  async function publishStates() {
    const { features } = createdOnGladys();
    if (!layout || !reading || features.size === 0) {
      return;
    }
    const counters = indexIds();
    const states = readingStates(gladys, layout, reading, config).filter((state) => {
      const id = state.device_feature_external_id;
      if (!features.has(id)) {
        return false;
      }
      // A lifetime counter that goes down would break the energy graphs: a
      // glitch of the inverter or the dongle, skipped.
      if (counters.has(id)) {
        if (state.state < (indexFloor.get(id) ?? -Infinity)) {
          logger.debug(`Counter ${id} went down (${state.state}): not published`);
          return false;
        }
        indexFloor.set(id, state.state);
      }
      return true;
    });
    try {
      const { count } = await gladys.publishChangedStates(states, { heartbeat: HEARTBEAT_MS });
      issues.ok('states', 'States accepted by Gladys again');
      logger.debug(`${count} state(s) published`);
    } catch (err) {
      issues.fail('states', `States not published (${err.message})`);
    }
  }

  function nudgeWidget(force = false) {
    if (!force && now() - lastNudgeAt < WIDGET_NUDGE_MS) {
      return;
    }
    lastNudgeAt = now();
    try {
      gladys.requestWidgetRefresh(WIDGET_KEY);
    } catch (err) {
      logger.debug(`Widget nudge not sent (${err.message})`);
    }
  }

  // --- Reading -------------------------------------------------------------------------

  async function accept(next) {
    reading = { ...next, fetchedAt: now() };
    failure = null;
    issues.ok('inverter', `The inverter at ${where()} answers again`);
    if (reachable !== true) {
      reachable = true;
      await refreshStatus();
      await publishTransport(DEVICE_TRANSPORTS.LOCAL);
    }
    await triggers.readingOk(deviceId(), faultKeys(reading), config.language);
    await publishStates();
  }

  async function markFailed(err) {
    failure = failureMessage(err, config.unitId);
    issues.fail('inverter', `The inverter at ${where()} cannot be read (${err.message})`);
    const wasReachable = reachable;
    reachable = false;
    await triggers.readingFailed(deviceId(), pick(failure, config.language));
    await refreshStatus();
    if (wasReachable !== false) {
      await publishTransport(DEVICE_TRANSPORTS.UNREACHABLE);
    }
  }

  /** Identify the inverter, publish its devices, keep the layout in /data. */
  async function discover(startedFor) {
    const found = await scanLayout(client);
    if (startedFor !== generation) {
      return found.reading; // the configuration changed meanwhile: dropped by readOnce
    }
    const previous = layout;
    // The serial number makes the external ids: one that reads empty on one
    // scan and not on another (a dongle answering zeros) must not change them.
    if (previous && (previous.identity.serial === '' || found.layout.identity.serial === '')) {
      found.layout.identity.serial = previous.identity.serial;
    }
    layout = found.layout;
    const { identity } = layout;
    if (
      !previous ||
      previous.identity.serial !== identity.serial ||
      previous.has.battery !== layout.has.battery ||
      previous.has.grid !== layout.has.grid
    ) {
      logger.info(
        `Inverter found at ${where()}: Sungrow ${identity.model} (${layout.family}, battery: ${layout.has.battery ? 'yes' : 'no'}, meter: ${layout.has.grid ? 'yes' : 'no'})`,
      );
    }
    await store
      .write(STORE_KEY, {
        target: { host: config.host, port: config.port, unitId: config.unitId },
        layout,
      })
      .catch((err) => logger.warn(`Cannot write /data (${err.message})`));
    await publishDevice();
    return found.reading;
  }

  /** One read of the inverter (discovery first when the map is not known). */
  async function readOnce({ rescan = false } = {}) {
    if (!client) {
      return; // queued before the address was emptied
    }
    const startedFor = generation;
    lastAttemptAt = now();
    try {
      const next =
        !layout || rescan ? await discover(startedFor) : await readValues(client, layout);
      if (startedFor !== generation) {
        return; // the configuration changed meanwhile
      }
      await accept(next);
    } catch (err) {
      if (startedFor !== generation) {
        return;
      }
      await markFailed(err);
      throw err;
    }
  }

  /**
   * One read at a time: a caller arriving during a read waits for it, unless
   * that read is for an older configuration or does not walk the map when a
   * walk is asked: then a new read follows it.
   */
  function read(options = {}) {
    const rescan = Boolean(options.rescan);
    if (running && runningFor.generation === generation && (runningFor.rescan || !rescan)) {
      return running;
    }
    const next = (running ?? Promise.resolve()).catch(() => {}).then(() => readOnce({ rescan }));
    running = next;
    runningFor = { generation, rescan };
    next
      .finally(() => {
        if (running === next) {
          running = null;
        }
      })
      .catch(() => {});
    return next;
  }

  async function cycle() {
    if (!isConfigured(config) || gladys.connected === false) {
      logger.debug('Cycle skipped (not configured or Gladys unreachable)');
      return;
    }
    // A device not added yet is not read on the timer, but must be found.
    if (layout && createdOnGladys().devices.length === 0) {
      logger.debug('Cycle skipped (device not added in Gladys)');
      return;
    }
    await read().catch(() => {});
    // A battery or a meter that answers now but not at the scan: scan again
    // (once an hour at most), so its features appear.
    const seen = reading?.seen;
    if (
      layout &&
      seen &&
      ((seen.battery && !layout.has.battery) || (seen.grid && !layout.has.grid)) &&
      now() - lastRescanAt >= RESCAN_GAP_MS
    ) {
      lastRescanAt = now();
      logger.info('A battery or a meter answers now: identifying the inverter again');
      await read({ rescan: true }).catch(() => {});
    }
    nudgeWidget();
  }

  function schedule() {
    clock.clear(timer);
    timer = null;
    if (!timers || stopped || !isConfigured(config)) {
      return;
    }
    timer = clock.set(async () => {
      timer = null;
      await cycle().catch((err) => logger.error(`Refresh cycle failed (${err.message})`));
      schedule();
    }, config.pollIntervalMs);
  }

  // --- Configuration -----------------------------------------------------------------

  async function applyConfig(raw) {
    const next = normalizeConfig(raw ?? {});
    const targetChanged = !sameTarget(config, next);
    const languageChanged = config.language !== next.language;
    config = next;
    lastStatus = null; // said again after a (re)connection or a save
    if (targetChanged || !client) {
      generation += 1;
      client?.close();
      client = null;
      layout = null;
      reading = null;
      indexFloor = new Map();
      reachable = null;
      failure = null;
      publishError = null;
      triggers.reset();
      if (isConfigured(config)) {
        client = createClient({ host: config.host, port: config.port, unitId: config.unitId });
        // Known from a previous run: the device is there even if the
        // inverter does not answer right now.
        const saved = await store.read(STORE_KEY);
        if (saved?.layout && sameTarget(saved.target ?? {}, config)) {
          layout = saved.layout;
          await publishDevice();
        }
      }
    } else if (languageChanged && layout) {
      // Names are frozen once created: only a new device takes the language.
      await publishDevice();
    }
    if (!isConfigured(config)) {
      clock.clear(timer);
      logger.info(
        config.invalidHost ? 'Invalid inverter address' : 'Waiting for the address of the inverter',
      );
      await refreshStatus();
      return;
    }
    await read({ rescan: true }).catch(() => {});
    await refreshStatus();
    schedule();
  }

  // --- Handlers ---------------------------------------------------------------------

  /** What the scene action reads: a reading younger than maxAgeMs, or a new one. */
  const inverterAccess = () => ({
    configured: () => isConfigured(config),
    externalId: deviceId,
    async fresh(maxAgeMs) {
      if (reading && reachable && now() - reading.fetchedAt < maxAgeMs) {
        return reading;
      }
      try {
        await read();
      } catch (err) {
        throw new ActionFailure(failureMessage(err, config.unitId));
      }
      return reading;
    },
  });

  const sceneActions = createSceneActions({ config: () => config, inverter: inverterAccess });

  const handlers = {
    async scanRequest() {
      logger.info('Discovery requested from Gladys');
      if (!isConfigured(config)) {
        return;
      }
      await read({ rescan: true }).catch(() => {});
    },

    /** The core's onPoll: a fallback, skipped while the timer is on time. */
    async poll(device) {
      if (!deviceIds().includes(device.external_id)) {
        return;
      }
      const age = now() - lastAttemptAt;
      if (age < config.pollIntervalMs * 0.9) {
        logger.debug(`onPoll: read ${age} ms ago, skipped`);
        return;
      }
      await cycle();
    },

    /** The device was just added (or updated): Gladys needs all its states now. */
    async deviceChanged(device) {
      if (!deviceIds().includes(device.external_id)) {
        return;
      }
      if (reading) {
        await publishStates();
      } else {
        await read().catch(() => {});
      }
      // The badge was not sent while the device did not exist in Gladys.
      if (reachable !== null) {
        await publishTransport(reachable ? DEVICE_TRANSPORTS.LOCAL : DEVICE_TRANSPORTS.UNREACHABLE);
      }
      nudgeWidget(true);
    },

    async deviceDeleted() {
      nudgeWidget(true);
    },

    async testConnection() {
      logger.info('Action: test the connection');
      if (!isConfigured(config)) {
        throw new ActionFailure(config.invalidHost ? MESSAGES.invalidHost : MESSAGES.notConfigured);
      }
      try {
        await read({ rescan: true });
      } catch (err) {
        throw new ActionFailure(failureMessage(err, config.unitId));
      }
      const { identity } = layout;
      return MESSAGES.found({
        model: identity.model,
        serial: identity.serial,
        battery: layout.has.battery,
        pvPower: reading.pvPower,
        state: stateText(stateName(reading.state), reading.state ?? 0),
      });
    },

    async widgetGet({ settings } = {}) {
      if (!isConfigured(config)) {
        return notConfiguredContent();
      }
      const { device, features } = createdOnGladys();
      // Without the inverter added, no cycle runs: read for the widget, at the
      // configured pace at most.
      if (!device && now() - lastAttemptAt >= config.pollIntervalMs) {
        await read().catch((err) => logger.debug(`Widget: inverter not read (${err.message})`));
      }
      if (!layout || !reading) {
        return noDataContent();
      }
      return buildContent({
        gladys,
        layout,
        reading,
        reachable: reachable === true,
        created: features,
        config,
        settings: settings ?? {},
        timeZone,
      });
    },

    sceneActions,
  };

  return {
    handlers,
    get config() {
      return config;
    },
    get layout() {
      return layout;
    },
    get reading() {
      return reading;
    },
    cycle,

    /** Register every handler on the Gladys client (before connect()). */
    register() {
      gladys.onScanRequest(() => handlers.scanRequest());
      gladys.onPoll((device) => handlers.poll(device));
      gladys.onDeviceCreated((device) => handlers.deviceChanged(device));
      gladys.onDeviceUpdated((device) => handlers.deviceChanged(device));
      gladys.onDeviceDeleted(() => handlers.deviceDeleted());
      gladys.onAction(ACTIONS.testConnection, () => handlers.testConnection());
      gladys.onWidgetGet(WIDGET_KEY, (request) => handlers.widgetGet(request));
      for (const [key, handler] of Object.entries(sceneActions)) {
        gladys.onSceneAction(key, (fields) => handler(fields));
      }
      gladys.onConfigUpdated(async (raw) => {
        logger.info('Configuration updated');
        await applyConfig(raw);
      });
      gladys.on('connected', async () => {
        try {
          await applyConfig(await gladys.getConfig());
        } catch (err) {
          logger.error(`Initialization failed (${err.message})`);
        }
      });
    },

    async stop() {
      stopped = true;
      clock.clear(timer);
      timer = null;
      await running?.catch(() => {});
      client?.close();
    },
  };
}
