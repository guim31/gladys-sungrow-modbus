// -----------------------------------------------------------------------------
// Conformity with the Gladys core, on every device discovered from the real
// register images of Sungrow inverters (hybrids with and without a battery,
// through a WiNet-S or the LAN port, SG string inverters with and without a
// meter), every feature-name language, and a refresh interval beyond the
// core's poll frequencies.
//
// The table (test/fixtures/gladys-feature-table.json) is extracted from the
// core code: a category/type couple missing there shows as "undefined" or
// without icon in Gladys, a poll frequency outside its list is a 400 on
// discovery, a feature without min/max is a 422 on "Add to Gladys".
// Do not loosen this test to make it pass: fix the integration.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createWorld } from './helpers/world.js';
import { loadImage, withMeter } from './helpers/sungrow.js';

const table = JSON.parse(
  await readFile(new URL('./fixtures/gladys-feature-table.json', import.meta.url), 'utf8'),
);

const scenarios = [
  { label: 'SH15T charging, French names', image: 'shCharging', config: {} },
  { label: 'SH10RS discharging at night', image: 'shDischarging', config: {} },
  { label: 'SH10RT importing', image: 'shImporting', config: {} },
  { label: 'SH10RT without battery', image: 'shNoBattery', config: {} },
  { label: 'SG15RT-P2 without meter', image: 'sgProducing', config: {} },
  { label: 'SG15RT at night', image: 'sgStandby', config: {} },
  {
    label: 'SG with a meter',
    image: withMeter(loadImage('sgProducing'), {
      powerW: 500,
      importKwh: 100,
      exportKwh: 200,
      importTodayKwh: 1,
      exportTodayKwh: 2,
    }),
    config: {},
  },
  { label: 'English names', image: 'shCharging', config: { language: 'en' } },
  { label: 'German names', image: 'shCharging', config: { language: 'de' } },
  { label: 'Spanish names', image: 'shCharging', config: { language: 'es' } },
  { label: 'refresh every 5 minutes', image: 'shCharging', config: { poll_interval: '300' } },
];

for (const scenario of scenarios) {
  test(`every discovered device follows the Gladys rules (${scenario.label})`, async () => {
    const world = await createWorld({ image: scenario.image, config: scenario.config });
    try {
      const devices = world.fake.discoveredDevices;
      assert.ok(devices.length >= 1, 'the inverter was not discovered');

      for (const device of devices) {
        const where = device.name;
        assert.ok(device.external_id, `${where}: external_id`);

        // should_poll: true if and only if poll_frequency is provided, in ms.
        if (device.poll_frequency === undefined) {
          assert.notEqual(device.should_poll, true, `${where}: should_poll without poll_frequency`);
        } else {
          assert.equal(device.should_poll, true, `${where}: poll_frequency without should_poll`);
          assert.ok(
            table.poll_frequencies_ms.includes(device.poll_frequency),
            `${where}: poll_frequency ${device.poll_frequency} is not one of ${table.poll_frequencies_ms}`,
          );
        }

        assert.ok(device.features.length > 0, `${where}: no feature`);
        const externalIds = new Set();
        const names = new Set();
        for (const feature of device.features) {
          const at = `${where} / ${feature.name}`;
          const pair = table.pairs[`${feature.category}/${feature.type}`];
          assert.ok(
            pair,
            `${at}: ${feature.category}/${feature.type} is not a couple Gladys knows`,
          );
          assert.ok(
            pair.label_en && pair.label_fr && pair.icon,
            `${at}: couple without label or icon`,
          );

          assert.equal(typeof feature.min, 'number', `${at}: min must be a number`);
          assert.equal(typeof feature.max, 'number', `${at}: max must be a number`);
          assert.ok(
            Number.isFinite(feature.min) && Number.isFinite(feature.max),
            `${at}: finite min/max`,
          );
          assert.ok(feature.min <= feature.max, `${at}: min > max`);
          assert.equal(typeof feature.read_only, 'boolean', `${at}: read_only must be a boolean`);
          assert.equal(
            typeof feature.has_feedback,
            'boolean',
            `${at}: has_feedback must be a boolean`,
          );
          if (feature.unit !== undefined) {
            assert.ok(table.units.includes(feature.unit), `${at}: unknown unit ${feature.unit}`);
          }

          assert.ok(!externalIds.has(feature.external_id), `${at}: duplicate external_id`);
          externalIds.add(feature.external_id);
          assert.ok(!names.has(feature.name), `${at}: duplicate feature name on the device`);
          names.add(feature.name);
        }
      }
    } finally {
      await world.stop();
    }
  });
}
