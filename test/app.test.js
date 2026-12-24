// -----------------------------------------------------------------------------
// The whole integration, end to end: the SDK's fake Gladys, a fake Sungrow
// inverter (Modbus TCP server on 127.0.0.1 holding the register images of real
// inverters), the app wired through register() as in index.js.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { createMemoryStore } from '../src/store.js';
import { WIDGET_KEY } from '../src/widgets.js';
import { createWorld, recordingLogger } from './helpers/world.js';
import { loadImage, patch, u32 } from './helpers/sungrow.js';

const ID = 'ext:test-integration:inverter:A2310000002';
const BATTERY_ID = 'ext:test-integration:battery:A2310000002';

/** A clock whose timer the test fires by hand. */
function manualClock() {
  const clock = {
    pending: null,
    set(callback, delay) {
      clock.pending = { callback, delay };
      return clock.pending;
    },
    clear(handle) {
      if (handle && clock.pending === handle) {
        clock.pending = null;
      }
    },
    async fire() {
      const { callback } = clock.pending;
      clock.pending = null;
      await callback();
    },
  };
  return clock;
}

/** A clock for Date.now(), moved by the test. */
function fakeNow(start = Date.parse('2026-06-21T10:00:00Z')) {
  let t = start;
  const now = () => t;
  now.advance = (ms) => {
    t += ms;
  };
  return now;
}

test('the inverter and its battery are discovered, every state published once added', async () => {
  const world = await createWorld({ createAll: false });
  try {
    assert.equal(world.device.external_id, ID);
    assert.equal(world.device.name, 'Sungrow SH15T');
    assert.equal(world.battery.external_id, BATTERY_ID);
    assert.equal(world.battery.name, 'Batterie Sungrow SH15T');
    assert.equal(world.fake.states.length, 0, 'nothing published before the devices are added');
    await world.createDevice();
    assert.equal(world.state('pv_power'), 4244);
    assert.equal(world.state('production_today'), 3.5);
    assert.equal(world.state('production_total'), 34221.5);
    assert.equal(world.state('grid_import_power'), 0);
    assert.equal(world.state('grid_export_power'), 21);
    assert.equal(world.state('grid_import_total'), 867.3);
    assert.equal(world.state('grid_export_total'), 31727.7);
    assert.equal(world.state('house_power'), 369);
    assert.equal(world.state('temperature'), 35.1);
    assert.equal(world.state('state'), 'En marche, bridé');
    const battery = (key) => world.state(key, { battery: true });
    assert.equal(battery('level'), 80.2);
    assert.equal(battery('charge_power'), 3758);
    assert.equal(battery('discharge_power'), 0);
    assert.equal(battery('charge_total'), 10111.7);
    assert.equal(battery('discharge_total'), 9699.6);
    assert.equal(battery('health'), 97);
    assert.equal(battery('temperature'), 12);
    assert.ok(world.fake.widgetRefreshes.includes(WIDGET_KEY));
    const badges = world.fake.transports.slice(-2).map((t) => [t.device_external_id, t.transport]);
    assert.deepEqual(badges.sort(), [
      [BATTERY_ID, 'local'],
      [ID, 'local'],
    ]);
    assert.deepEqual(world.fake.connectionStatus, { connected: true });
  } finally {
    await world.stop();
  }
});

test('an SG without a meter: PV features only, no battery device', async () => {
  const world = await createWorld({ image: 'sgProducing' });
  try {
    assert.equal(world.battery, undefined);
    const keys = world.device.features.map((f) => f.external_id.split(':').pop());
    assert.deepEqual(keys, [
      'pv_power',
      'production_today',
      'production_total',
      'temperature',
      'state',
    ]);
    assert.equal(world.state('production_total'), 2910.3);
    assert.equal(world.state('state'), 'En marche');
  } finally {
    await world.stop();
  }
});

test('the container reads the inverter on its own timer, without onPoll', async () => {
  const clock = manualClock();
  const world = await createWorld({ timers: true, clock });
  try {
    assert.equal(clock.pending.delay, 30000);
    const before = world.server.requests.length;
    world.load(
      patch(loadImage('shCharging'), { 13000: 0x04 + 0x08 }), // discharging, no PV bit
    );
    await clock.fire();
    assert.ok(world.server.requests.length > before, 'the timer read the inverter');
    assert.equal(world.state('charge_power', { battery: true }), 0);
    assert.equal(world.state('discharge_power', { battery: true }), 3758);
    assert.ok(clock.pending, 'the next read is scheduled');
  } finally {
    await world.stop();
  }
});

test('devices not added yet are not read on the timer', async () => {
  const world = await createWorld({ createAll: false });
  try {
    const before = world.server.requests.length;
    await world.app.cycle();
    assert.equal(world.server.requests.length, before);
  } finally {
    await world.stop();
  }
});

test('only changed states are published, and onPoll is skipped right after a read', async () => {
  const now = fakeNow();
  const world = await createWorld({ now });
  try {
    const published = world.fake.states.length;
    now.advance(30000);
    await world.app.cycle();
    assert.equal(world.fake.states.length, published, 'same registers, nothing published');

    const requests = world.server.requests.length;
    now.advance(1000);
    await world.fake.poll(world.battery);
    assert.equal(world.server.requests.length, requests, 'onPoll skipped: the timer just read');

    now.advance(30000);
    await world.fake.poll(world.battery);
    assert.ok(world.server.requests.length > requests, 'onPoll reads when the timer is late');
  } finally {
    await world.stop();
  }
});

test('a lifetime counter that goes down is not published', async () => {
  const now = fakeNow();
  const world = await createWorld({ now });
  try {
    world.load(patch(loadImage('shCharging'), u32(13002, 342000))); // 34200.0 < 34221.5
    now.advance(30000);
    await world.app.cycle();
    assert.equal(world.state('production_total'), 34221.5);
    world.load(patch(loadImage('shCharging'), u32(13002, 342300)));
    now.advance(30000);
    await world.app.cycle();
    assert.equal(world.state('production_total'), 34230);
  } finally {
    await world.stop();
  }
});

test('a normal cycle writes nothing at the info level', async () => {
  const logger = recordingLogger();
  const now = fakeNow();
  const world = await createWorld({ logger, now });
  try {
    logger.lines.length = 0;
    now.advance(30000);
    world.load(patch(loadImage('shCharging'), { 13000: 0x04 })); // now discharging
    await world.app.cycle();
    now.advance(30000);
    await world.app.cycle();
    assert.deepEqual(
      logger.lines.filter((line) => line.level !== 'debug'),
      [],
    );
  } finally {
    await world.stop();
  }
});

test('a fault state fires inverter_fault once, with its key and description', async () => {
  const now = fakeNow();
  const world = await createWorld({ now });
  try {
    assert.equal(world.fake.sceneEvents.length, 0, 'no event on the first reading');
    world.load(patch(loadImage('shCharging'), { 12999: 0x5500 }));
    now.advance(30000);
    await world.app.cycle();
    const events = world.fake.sceneEvents.filter((e) => e.key === 'inverter_fault');
    assert.equal(events.length, 1);
    assert.deepEqual(events[0].data, { device: ID, event: 'fault', description: 'Défaut' });
    assert.equal(world.state('state'), 'Défaut');

    now.advance(30000);
    await world.app.cycle();
    assert.equal(world.fake.sceneEvents.length, 1, 'a lasting fault fires once');
  } finally {
    await world.stop();
  }
});

test('an inverter that stops answering: status, badge, trigger after three reads, then back', async () => {
  const now = fakeNow();
  const world = await createWorld({ now, timeoutMs: 200 });
  try {
    world.server.behaviour.mute = true;
    for (let i = 0; i < 3; i += 1) {
      now.advance(30000);
      await world.app.cycle();
    }
    const status = world.fake.connectionStatus;
    assert.equal(status.connected, false);
    assert.deepEqual(Object.keys(status.message).sort(), ['de', 'en', 'es', 'fr']);
    assert.equal(world.fake.transports.at(-1).transport, 'unreachable');
    const lost = world.fake.sceneEvents.filter((e) => e.key === 'inverter_unreachable');
    assert.equal(lost.length, 1);
    assert.equal(lost[0].data.device, ID);
    assert.ok(lost[0].data.reason);

    world.server.behaviour.mute = false;
    now.advance(30000);
    await world.app.cycle();
    assert.deepEqual(world.fake.connectionStatus, { connected: true });
    assert.equal(world.fake.transports.at(-1).transport, 'local');
    assert.equal(world.fake.sceneEvents.filter((e) => e.key === 'inverter_reachable').length, 1);
  } finally {
    await world.stop();
  }
});

test('a wrong unit id says so, in the status and in red for the test action', async () => {
  const world = await createWorld({ server: { anyUnit: false }, config: { unit_id: 3 } });
  try {
    assert.equal(world.fake.connectionStatus.connected, false);
    assert.match(world.fake.connectionStatus.message.fr, /identifiant d'esclave 3/);
    const ack = await world.fake.action('test_connection');
    assert.equal(ack.success, false);
    assert.match(ack.error.fr, /Aucun onduleur ne répond/);
  } finally {
    await world.stop();
  }
});

test('after a restart, the devices kept in /data are published even if the inverter is silent', async () => {
  const store = createMemoryStore();
  const first = await createWorld({ store });
  const { port } = first.server;
  await first.stop();
  const second = await createWorld({ store, config: { port }, createAll: false });
  try {
    // Same target, nothing listens any more: the saved layout is published.
    assert.deepEqual(
      second.fake.discoveredDevices.map((d) => d.external_id),
      [ID, BATTERY_ID],
    );
    assert.equal(second.fake.connectionStatus.connected, false);
  } finally {
    await second.stop();
  }
  const saved = await store.read('inverter');
  assert.equal(saved.target.port, port);
  assert.equal(saved.layout.identity.model, 'SH15T');
});

test('test_connection: success in green, failures in red with a French message', async () => {
  const world = await createWorld();
  try {
    const ok = await world.fake.action('test_connection');
    assert.equal(ok.success, true);
    assert.equal(
      ok.data.message.fr,
      'Connecté au Sungrow SH15T (A2310000002), avec batterie. Actuellement : 4244 W PV, En marche, bridé.',
    );

    await world.fake.configUpdated({ host: world.server.host, port: 1 });
    const refused = await world.fake.action('test_connection');
    assert.equal(refused.success, false);
    assert.match(refused.error.fr, /connexion est refusée|injoignable/);

    await world.fake.configUpdated({ host: '' });
    const empty = await world.fake.action('test_connection');
    assert.equal(empty.success, false);
    assert.match(empty.error.fr, /Saisissez l'adresse IP/);
    assert.equal(world.fake.connectionStatus.connected, false);
  } finally {
    await world.stop();
  }
});

test('read_inverter hands the values to the scene, and fails in red', async () => {
  const now = fakeNow();
  const world = await createWorld({ now, timeoutMs: 200 });
  try {
    const ok = await world.fake.sceneAction('read_inverter', { device: ID });
    assert.equal(ok.success, true);
    assert.deepEqual(ok.data.outputs, {
      pv_power: 4244,
      production_today: 3.5,
      production_total: 34221.5,
      grid_import_power: 0,
      grid_export_power: 21,
      grid_import_today: 0.4,
      grid_export_today: 0,
      house_power: 369,
      battery_level: 80.2,
      battery_power: 3758,
      state: 'En marche, bridé',
      producing: true,
    });

    const other = await world.fake.sceneAction('read_inverter', { device: 'ext:other' });
    assert.equal(other.success, false);
    assert.match(other.error.fr, /n'est pas l'onduleur Sungrow/);

    // A reading younger than 10 s is reused, an older one is read again.
    world.server.behaviour.mute = true;
    now.advance(5000);
    assert.equal((await world.fake.sceneAction('read_inverter', {})).success, true);
    now.advance(10000);
    const silent = await world.fake.sceneAction('read_inverter', { device: ID });
    assert.equal(silent.success, false);
    assert.match(silent.error.fr, /Rien ne répond/);
  } finally {
    await world.stop();
  }
});

test('the widget: valid content bound to existing features, settings honoured', async () => {
  const world = await createWorld();
  try {
    const externalIds = new Set(
      [world.device, world.battery].flatMap((d) => d.features.map((f) => f.external_id)),
    );
    const ack = await world.fake.widgetGet(WIDGET_KEY, { settings: {} });
    assert.equal(ack.success, true);
    const { content } = ack.data;
    assert.deepEqual(validateWidgetContent(content), []);
    for (const component of content.components) {
      for (const id of [component.device_feature, ...(component.device_features ?? [])]) {
        if (id) {
          assert.ok(externalIds.has(id), `${id} is not a feature of the devices`);
        }
      }
    }
    assert.equal(content.components.filter((c) => c.type === 'value').length, 4);
    assert.ok(content.components.some((c) => c.type === 'chart'));
    const status = content.components.find((c) => c.type === 'status');
    const labels = status.items.map((item) => item.label.en);
    assert.deepEqual(labels, ['Inverter', 'Grid', 'Battery', 'Grid today', 'Updated']);
    assert.equal(status.items[1].value.fr, 'Injection 21 W');
    assert.equal(status.items[2].value.fr, 'En charge 3,76 kW');

    const bare = await world.fake.widgetGet(WIDGET_KEY, {
      settings: { show_chart: false, show_details: false },
    });
    const bareContent = bare.data.content;
    assert.deepEqual(validateWidgetContent(bareContent), []);
    assert.ok(!bareContent.components.some((c) => c.type === 'chart'));
    const bareStatus = bareContent.components.find((c) => c.type === 'status');
    assert.ok(!bareStatus.items.some((item) => item.label.en === 'Grid today'));

    await world.fake.configUpdated({ host: '' });
    const empty = await world.fake.widgetGet(WIDGET_KEY, {});
    assert.deepEqual(validateWidgetContent(empty.data.content), []);
    assert.match(empty.data.content.components[0].text.fr, /Saisissez l'adresse IP/);
  } finally {
    await world.stop();
  }
});

test('the widget is refreshed when a device is renamed or deleted', async () => {
  const world = await createWorld();
  try {
    const count = world.fake.widgetRefreshes.length;
    await world.fake.deviceUpdated({ ...world.device, name: 'Toit' });
    await world.fake.deviceDeleted(world.battery);
    assert.ok(world.fake.widgetRefreshes.length >= count + 1);
  } finally {
    await world.stop();
  }
});

test('an address with a scheme or a port is refused without any request', async () => {
  const world = await createWorld({ config: { host: 'http://192.0.2.30:502' } });
  try {
    assert.equal(world.server.requests.length, 0);
    assert.equal(world.fake.connectionStatus.connected, false);
    assert.match(world.fake.connectionStatus.message.en, /not valid/);
  } finally {
    await world.stop();
  }
});

test('feature ids stay the same, whatever the language', async () => {
  const fr = await createWorld();
  const frIds = [fr.device, fr.battery].flatMap((d) => d.features.map((f) => f.external_id));
  await fr.stop();
  const de = await createWorld({ config: { language: 'de' } });
  try {
    assert.deepEqual(
      [de.device, de.battery].flatMap((d) => d.features.map((f) => f.external_id)),
      frIds,
    );
    assert.equal(de.device.features[0].name, 'PV-Leistung');
    assert.equal(de.battery.name, 'Sungrow SH15T Batterie');
  } finally {
    await de.stop();
  }
});

test('a new address saved during a read is read at once, not at the next cycle', async () => {
  const now = fakeNow();
  const world = await createWorld({ now });
  try {
    world.server.behaviour.latencyMs = 150;
    now.advance(30000);
    const cycle = world.app.cycle();
    await new Promise((resolve) => setTimeout(resolve, 50));
    await world.fake.configUpdated({
      host: world.server.host,
      port: world.server.port,
      unit_id: 2,
    });
    await cycle;
    assert.equal(world.app.config.unitId, 2);
    assert.ok(world.app.layout, 'the new target was identified');
    assert.ok(world.app.reading, 'and read');
    assert.deepEqual(world.fake.connectionStatus, { connected: true });
  } finally {
    await world.stop();
  }
});

test('a battery that answers after the scan is found again, its device published', async () => {
  const now = fakeNow();
  const noBattery = patch(loadImage('shCharging'), { 13019: 0, 13023: 0 });
  const world = await createWorld({ now, image: noBattery });
  try {
    assert.equal(world.battery, undefined);
    world.load('shCharging');
    now.advance(30000);
    await world.app.cycle();
    assert.equal(world.battery?.external_id, BATTERY_ID);
    // Not again within the hour.
    const scans = world.server.requests.filter((r) => r.address === 4989).length;
    world.load(noBattery);
    now.advance(30000);
    await world.app.cycle();
    assert.equal(world.server.requests.filter((r) => r.address === 4989).length, scans);
  } finally {
    await world.stop();
  }
});

test('a serial number that reads empty on a later scan keeps the external ids', async () => {
  const world = await createWorld();
  try {
    const blank = patch(
      loadImage('shCharging'),
      Object.fromEntries([...Array(10).keys()].map((i) => [4989 + i, 0])),
    );
    world.load(blank);
    await world.fake.scanRequest();
    assert.equal(world.device.external_id, ID);
  } finally {
    await world.stop();
  }
});
