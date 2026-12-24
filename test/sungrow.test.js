// -----------------------------------------------------------------------------
// The Sungrow register map against the register images of real inverters
// (test/fixtures/sungrow, from mkaiser's published diagnoses): identity,
// battery and meter detection, decoding, and the requests each cycle costs.
// The expected values were checked against the values mkaiser's own decoder
// printed for the same registers.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ModbusClient, ModbusException } from '../src/modbus.js';
import {
  FAMILY,
  SungrowError,
  batteryMagnitude,
  block,
  familyOf,
  modelName,
  readValues,
  scanLayout,
  stateName,
} from '../src/sungrow.js';
import { createFakeModbusServer } from './helpers/fakeModbus.js';
import { loadImage, patch, u32, unitFrom, withMeter } from './helpers/sungrow.js';

async function scan(image, options = {}) {
  const map = typeof image === 'string' ? loadImage(image) : image;
  const server = await createFakeModbusServer({ units: { 1: unitFrom(map) }, ...options });
  const client = new ModbusClient({
    host: server.host,
    port: server.port,
    unitId: options.unitId ?? 1,
    timeoutMs: 300,
  });
  try {
    const found = await scanLayout(client);
    const before = server.requests.length;
    const again = await readValues(client, found.layout);
    return { ...found, again, cycleRequests: server.requests.slice(before) };
  } finally {
    client.close();
    await server.close();
  }
}

const requests = (list) => list.map((r) => `${r.functionCode}:${r.address}+${r.count}`);

test('decoding: low word first, signed values, and the "no value" sentinels', () => {
  const b = block(100, [0x0001, 0x0002, 0xfffb, 0xffff, 0xffff, 0x7fff, 0xffff, 0x7fff, 0x8000]);
  assert.equal(b.u32(100), 0x20001);
  assert.equal(b.s32(102), -5); // 0xFFFFFFFB
  assert.equal(b.u32(103), null); // 0xFFFFFFFF
  assert.equal(b.s32(106), null); // 0x7FFFFFFF, low word first: meter disconnected
  assert.equal(b.u16(103), null);
  assert.equal(b.s16(105), null);
  assert.equal(b.s16(108), -32768);
  assert.equal(b.u16(200), null, 'outside the block');
  assert.equal(block(0, [0x4132, 0x3300, 0x5858]).text(0, 3), 'A23');
});

test('model family and name from the device type code', () => {
  assert.equal(familyOf(0x0e03), FAMILY.hybrid);
  assert.equal(modelName(0x0e03), 'SH10RT');
  assert.equal(familyOf(0x2445), FAMILY.string);
  assert.equal(modelName(0x2445), 'SG15RT-P2');
  assert.equal(familyOf(0x0eff), FAMILY.hybrid, 'an unlisted 0x0Exx code is a hybrid');
  assert.equal(modelName(0x0eff), null);
  assert.equal(stateName(0x8100), 'derating');
  assert.equal(stateName(0x1234), null);
});

test('battery power: a magnitude, also from firmware that writes it in two complement', () => {
  assert.equal(batteryMagnitude(632), 632);
  assert.equal(batteryMagnitude(62365), 3171); // SAPPHIRE-H 01011.95.03
  assert.equal(batteryMagnitude(null), null);
});

test('SH10RS through a WiNet-S, battery discharging at night', async () => {
  const { layout, reading, again, cycleRequests } = await scan('shDischarging');
  assert.deepEqual(layout, {
    family: 'hybrid',
    identity: { serial: 'A2210000001', typeCode: 0x0d1b, model: 'SH10RS', nominalW: 10000 },
    has: { battery: true, grid: true, preciseTotal: false },
  });
  assert.equal(reading.state, 0x0000);
  assert.equal(reading.pvPower, 0);
  assert.equal(reading.todayKwh, 36.9);
  assert.equal(reading.totalKwh, 18941);
  assert.equal(reading.houseW, 622);
  assert.equal(reading.gridImportW, 0);
  assert.equal(reading.gridExportW, 0);
  assert.equal(reading.importTotalKwh, 452.4);
  assert.equal(reading.exportTotalKwh, 9996.4);
  assert.deepEqual(reading.battery, {
    level: 77.3,
    chargeW: 0,
    dischargeW: 632,
    health: 99,
    temperature: 25.2,
    voltage: 331.8,
    chargeTotalKwh: 5895.4,
    dischargeTotalKwh: 5185.3,
    chargeTodayKwh: 9.5,
    dischargeTodayKwh: 8.8,
  });
  assert.deepEqual(again, reading);
  assert.deepEqual(requests(cycleRequests), ['4:5002+19', '4:12999+48']);
});

test('SH15T through a WiNet-S, charging from the panels and feeding in a little', async () => {
  const { layout, reading } = await scan('shCharging');
  assert.equal(layout.identity.model, 'SH15T');
  assert.equal(stateName(reading.state), 'derating'); // 0x8100, as a WiNet-S re-encodes it
  assert.equal(reading.pvPower, 4244);
  assert.equal(reading.totalKwh, 34221.5);
  assert.equal(reading.gridExportW, 21);
  assert.equal(reading.gridImportW, 0);
  assert.equal(reading.houseW, 369);
  assert.equal(reading.battery.chargeW, 3758);
  assert.equal(reading.battery.dischargeW, 0);
  assert.equal(reading.battery.level, 80.2);
});

test('SH10RT on its LAN port, drawing from the grid', async () => {
  const { reading } = await scan('shImporting');
  assert.equal(stateName(reading.state), 'running'); // 0x0040
  assert.equal(reading.gridImportW, 1061);
  assert.equal(reading.gridExportW, 0);
  assert.equal(reading.houseW, 1001);
  assert.equal(reading.importTodayKwh, 17.5);
  assert.equal(reading.battery.level, 0.1);
  assert.equal(reading.battery.chargeW, 0);
  assert.equal(reading.battery.dischargeW, 0);
});

test('SH10RT without a battery: no battery device, a disconnected load reads as nothing', async () => {
  const { layout, reading } = await scan('shNoBattery');
  assert.equal(layout.has.battery, false);
  assert.equal(reading.battery, null);
  assert.equal(reading.houseW, null); // 0x7FFFFFFF
  assert.equal(reading.pvPower, 962);
});

test('SG15RT-P2 through a WiNet-S: PV only, no meter, the precise lifetime counter', async () => {
  const { layout, reading, cycleRequests } = await scan('sgProducing');
  assert.deepEqual(layout.has, { battery: false, grid: false, preciseTotal: true });
  assert.equal(layout.identity.model, 'SG15RT-P2');
  assert.equal(stateName(reading.state), 'running');
  assert.equal(reading.pvPower, 1255);
  assert.equal(reading.todayKwh, 1.6);
  assert.equal(reading.totalKwh, 2910.3); // 5144 in 0.1 kWh, not 5004's whole kWh
  assert.equal(reading.temperature, 20.3);
  assert.equal(reading.gridImportW, null);
  assert.deepEqual(requests(cycleRequests), ['4:5002+36', '4:5143+2']);
});

test('SG at night: standby, the parked temperature is not a reading', async () => {
  const { reading } = await scan('sgStandby');
  assert.equal(stateName(reading.state), 'standby'); // 0x1400
  assert.equal(reading.temperature, null);
  assert.equal(reading.totalKwh, 37637.6);
});

test('SG with a smart meter: grid powers and indexes, house consumption derived', async () => {
  const image = withMeter(loadImage('sgProducing'), {
    powerW: -300, // drawing 300 W
    importKwh: 1234.5,
    exportKwh: 678.9,
    importTodayKwh: 3.2,
    exportTodayKwh: 1.1,
  });
  const { layout, reading, cycleRequests } = await scan(image);
  assert.equal(layout.has.grid, true);
  assert.equal(reading.gridImportW, 300);
  assert.equal(reading.gridExportW, 0);
  assert.equal(reading.houseW, 1176 + 300); // AC output + grid
  assert.equal(reading.importTotalKwh, 1234.5);
  assert.equal(reading.exportTotalKwh, 678.9);
  assert.deepEqual(requests(cycleRequests), ['4:5002+36', '4:5082+18', '4:5143+2']);
});

test('SG without the precise counter: whole kWh from 5004', async () => {
  const image = patch(loadImage('sgProducing'), { 5143: null, 5144: null });
  const { layout, reading } = await scan(image);
  assert.equal(layout.has.preciseTotal, false);
  assert.equal(reading.totalKwh, 2910);
  const disagreeing = patch(loadImage('sgProducing'), u32(5143, 5));
  assert.equal((await scan(disagreeing)).layout.has.preciseTotal, false);
});

test('nothing at that unit id: a gateway exception, or an empty identity', async () => {
  await assert.rejects(
    scan('shCharging', { unitId: 3 }),
    (err) => err instanceof ModbusException && err.code === 11,
  );
  await assert.rejects(
    scan(patch(loadImage('shCharging'), { 4999: 0 })),
    (err) => err instanceof SungrowError && err.code === 'noInverter',
  );
  await assert.rejects(
    scan(patch(loadImage('shCharging'), { 4995: null })),
    (err) => err instanceof SungrowError,
  );
});

test('a lifetime counter beyond any house (broken high word) reads as nothing', async () => {
  // SUNSTONE-H P067: 0xFFFF as the high word of the battery charge counter.
  const image = patch(loadImage('shDischarging'), { 13041: 0xffff });
  const { reading } = await scan(image);
  assert.equal(reading.battery.chargeTotalKwh, null);
  assert.equal(reading.battery.dischargeTotalKwh, 5185.3);
});

test('a negative house load (power flow bit 0x80) is not a consumption', async () => {
  const image = patch(loadImage('shCharging'), { ...u32(13007, -1065), 13000: 0xa3 });
  const { reading } = await scan(image);
  assert.equal(reading.houseW, null);
});
