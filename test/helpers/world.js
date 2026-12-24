// -----------------------------------------------------------------------------
// A complete test world: the SDK's fake Gladys, a fake Sungrow inverter (Modbus
// TCP server on 127.0.0.1 holding a real register image), an in-memory /data,
// and the integration wired on top through register() — the very wiring
// index.js uses.
// -----------------------------------------------------------------------------

import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { createApp } from '../../src/app.js';
import { ModbusClient } from '../../src/modbus.js';
import { createMemoryStore } from '../../src/store.js';
import { createFakeModbusServer } from './fakeModbus.js';
import { loadImage, unitFrom } from './sungrow.js';

// Keep the test output readable (LOG_LEVEL is read on every log call).
// LOG_LEVEL=debug npm test shows them.
process.env.LOG_LEVEL ??= 'silent';

/** A logger that keeps its lines, for the tests on the log levels. */
export function recordingLogger() {
  const lines = [];
  const log = (level) => (message) => lines.push({ level, message });
  return {
    lines,
    debug: log('debug'),
    info: log('info'),
    warn: log('warn'),
    error: log('error'),
  };
}

/**
 * @param {object} [options]
 * @param {string|Map} [options.image] a name of IMAGES (helpers/sungrow.js) or an image
 * @param {object} [options.server] options of the fake server (maxConnections...)
 * @param {object} [options.config] the integration config; host and port default to the server's
 * @param {boolean} [options.connect]
 * @param {boolean} [options.createAll] add the discovered device to Gladys
 * @param {object} [options.store]
 * @param {() => number} [options.now]
 * @param {object} [options.logger]
 * @param {number} [options.timeoutMs] of the Modbus client
 * @param {boolean} [options.timers] run the app's own refresh timer
 * @param {object} [options.clock] its timer functions
 */
export async function createWorld({
  image = 'shCharging',
  server: serverOptions = {},
  config = {},
  connect = true,
  createAll = true,
  store = createMemoryStore(),
  now,
  logger,
  timeoutMs = 500,
  timers = false,
  clock,
} = {}) {
  const map = typeof image === 'string' ? loadImage(image) : image;
  const server = await createFakeModbusServer({
    units: { 1: unitFrom(map) },
    maxConnections: 1,
    anyUnit: true,
    ...serverOptions,
  });
  const gladys = createFakeGladys({
    config: { host: server.host, port: server.port, ...config },
  });
  const app = createApp({
    gladys,
    store,
    timers,
    ...(clock ? { clock } : {}),
    createClient: (options) => new ModbusClient({ ...options, timeoutMs, ...(now ? { now } : {}) }),
    ...(now ? { now } : {}),
    ...(logger ? { logger } : {}),
    timeZone: 'Europe/Paris',
  });
  app.register();
  const world = {
    gladys,
    fake: gladys.fake,
    app,
    server,
    store,
    /** The inverter device, as last discovered. */
    get device() {
      return gladys.fake.discoveredDevices.find((d) => d.external_id.includes(':inverter:'));
    },
    /** The battery device, as last discovered (undefined without a battery). */
    get battery() {
      return gladys.fake.discoveredDevices.find((d) => d.external_id.includes(':battery:'));
    },
    /** Add the discovered devices to Gladys, as the user does from the Discovery tab. */
    async createDevice() {
      for (const device of [world.device, world.battery].filter(Boolean)) {
        await gladys.fake.deviceCreated(device);
      }
    },
    /** The last state of a feature, by its key (of the battery with { battery: true }). */
    state(key, { battery = false } = {}) {
      const device = battery ? world.battery : world.device;
      return gladys.fake.lastState(`${device.external_id}:${key}`);
    },
    /** Replace the registers the server holds (a new instant). */
    load(next) {
      const unit = unitFrom(typeof next === 'string' ? loadImage(next) : next);
      server.units[1].input = unit.input;
    },
    async stop() {
      await app.stop();
      await server.close();
    },
  };
  if (connect) {
    await gladys.connect();
    if (createAll && world.device) {
      await world.createDevice();
    }
  }
  return world;
}
