// -----------------------------------------------------------------------------
// The Modbus TCP client, for real over TCP on 127.0.0.1 against the fake
// server (its own framing, written independently): reads, long reads split at
// 125 registers, exceptions, timeouts, a refused connection and its back-off,
// a reset idle connection, a port that does not speak Modbus, and a device
// that takes one connection at a time. Sungrow registers are input registers
// (function 4).
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import {
  ModbusClient,
  ModbusConnectionError,
  ModbusException,
  decodeTcp,
  encodeTcp,
  parseReadResponse,
  readRequest,
} from '../src/modbus.js';
import { closedPort, createFakeModbusServer } from './helpers/fakeModbus.js';
import { loadImage, unitFrom } from './helpers/sungrow.js';

async function sungrowServer(options = {}) {
  return createFakeModbusServer({
    units: { 1: unitFrom(loadImage('shCharging')) },
    maxConnections: 1,
    anyUnit: true,
    ...options,
  });
}

const clientOf = (server, options = {}) =>
  new ModbusClient({ host: server.host, port: server.port, unitId: 1, timeoutMs: 300, ...options });

test('an exception under another function code is still an exception (pymodbus: 0x80 / 0x0B)', () => {
  assert.throws(
    () => parseReadResponse(Buffer.from([0x80, 0x0b]), 1),
    (err) => err instanceof ModbusException && err.code === 11,
  );
  assert.throws(
    () => parseReadResponse(Buffer.from([0x84, 0x02]), 1),
    (err) => err instanceof ModbusException && err.code === 2,
  );
  assert.deepEqual(parseReadResponse(Buffer.from([4, 2, 0x0e, 0x25]), 1), [0x0e25]);
});

test('frames: request PDU, MBAP header, decoding in pieces', () => {
  assert.deepEqual([...readRequest(4999, 2)], [4, 0x13, 0x87, 0, 2]);
  assert.deepEqual([...readRequest(40000, 2, 3)], [3, 0x9c, 0x40, 0, 2]);
  assert.throws(() => readRequest(40000, 126), RangeError);
  assert.throws(() => readRequest(65535, 2), RangeError);
  const frame = encodeTcp(7, 1, Buffer.from([3, 4, 0x53, 0x75, 0x6e, 0x53]));
  assert.deepEqual([...frame.subarray(0, 7)], [0, 7, 0, 0, 0, 7, 1]);
  assert.equal(decodeTcp(frame.subarray(0, 9)).frame, null);
  const { frame: decoded, rest } = decodeTcp(Buffer.concat([frame, Buffer.from([0])]));
  assert.equal(decoded.transactionId, 7);
  assert.deepEqual([...decoded.pdu], [3, 4, 0x53, 0x75, 0x6e, 0x53]);
  assert.equal(rest.length, 1);
  assert.throws(() => decodeTcp(Buffer.from('HTTP/1.1 400 Bad Request\r\n')), /Not a Modbus/);
});

test('reads input registers, and a long block in requests of 125 registers at most', async () => {
  const server = await sungrowServer();
  server.units[1].zeros('input', 13109, 300);
  const client = clientOf(server);
  try {
    assert.deepEqual(await client.read(4999, 2), [3621, 150]);
    assert.equal(server.requests[0].functionCode, 4);
    const words = await client.read(12999, 300);
    assert.equal(words.length, 300);
    assert.deepEqual(words.slice(0, 4), [33024, 11, 35, 14535]);
    const reads = server.requests.slice(1).map((request) => [request.address, request.count]);
    assert.deepEqual(reads, [
      [12999, 125],
      [13124, 125],
      [13249, 50],
    ]);
    assert.equal(server.connectionCount, 1, 'one connection, kept open');
  } finally {
    client.close();
    await server.close();
  }
});

test('an address the inverter does not have is a Modbus exception, the connection stays', async () => {
  const server = await sungrowServer();
  const client = clientOf(server);
  try {
    await assert.rejects(
      client.read(0, 2),
      (err) => err instanceof ModbusException && err.code === 2,
    );
    assert.deepEqual(await client.read(4999, 2), [3621, 150]);
    assert.equal(client.isOpen, true);
  } finally {
    client.close();
    await server.close();
  }
});

test('a busy answer is retried once after a pause', async () => {
  const server = await sungrowServer();
  const client = clientOf(server, { timeoutMs: 2000 });
  try {
    server.behaviour.nextException = 6;
    assert.deepEqual(await client.read(4999, 2), [3621, 150]);
    assert.equal(server.requests.length, 2);
  } finally {
    client.close();
    await server.close();
  }
});

test('no answer: a timeout, then the next request opens a fresh connection', async () => {
  const server = await sungrowServer();
  const client = clientOf(server);
  try {
    server.behaviour.mute = true;
    await assert.rejects(
      client.read(4999, 2),
      (err) => err instanceof ModbusConnectionError && err.reason === 'timeout',
    );
    server.behaviour.mute = false;
    // The muted socket was dropped by the client; the server frees its slot.
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.deepEqual(await client.read(4999, 2), [3621, 150]);
  } finally {
    client.close();
    await server.close();
  }
});

test('a connection reset while idle is retried once on a fresh connection', async () => {
  const server = await sungrowServer();
  const client = clientOf(server);
  try {
    await client.read(4999, 2);
    server.behaviour.dropNext = true;
    assert.deepEqual(await client.read(4999, 2), [3621, 150]);
  } finally {
    client.close();
    await server.close();
  }
});

test('a refused connection backs off: the requests in between fail at once', async () => {
  let clock = 1_000_000;
  const port = await closedPort();
  const client = new ModbusClient({
    host: '127.0.0.1',
    port,
    unitId: 1,
    timeoutMs: 500,
    now: () => clock,
  });
  try {
    await assert.rejects(
      client.read(4999, 2),
      (err) => err instanceof ModbusConnectionError && err.reason === 'refused',
    );
    let attempts = 0;
    const counting = new ModbusClient({
      host: '127.0.0.1',
      port,
      unitId: 1,
      createSocket: (options) => {
        attempts += 1;
        return net.createConnection(options);
      },
      now: () => clock,
    });
    await assert.rejects(counting.read(4999, 2));
    await assert.rejects(counting.read(4999, 2));
    assert.equal(attempts, 1, 'no second attempt within the back-off');
    clock += 1500;
    await assert.rejects(counting.read(4999, 2));
    assert.equal(attempts, 2, 'tried again after the back-off');
    counting.close();
  } finally {
    client.close();
  }
});

test('a second client is reset by a device that takes one connection only', async () => {
  const server = await sungrowServer();
  const first = clientOf(server);
  const second = clientOf(server);
  try {
    await first.read(4999, 2);
    await assert.rejects(second.read(4999, 2), (err) => err instanceof ModbusConnectionError);
    // The first one is not disturbed.
    assert.deepEqual(await first.read(4999, 2), [3621, 150]);
  } finally {
    first.close();
    second.close();
    await server.close();
  }
});

test('a port that answers something else than Modbus TCP is reported as such', async () => {
  const web = net.createServer((socket) => {
    socket.on('error', () => {});
    socket.on('data', () => socket.write('HTTP/1.1 400 Bad Request\r\n\r\n'));
  });
  await new Promise((resolve) => web.listen(0, '127.0.0.1', resolve));
  const client = new ModbusClient({
    host: '127.0.0.1',
    port: web.address().port,
    unitId: 1,
    timeoutMs: 500,
  });
  try {
    await assert.rejects(
      client.read(4999, 2),
      (err) => err instanceof ModbusConnectionError && err.reason === 'garbled',
    );
  } finally {
    client.close();
    await new Promise((resolve) => web.close(resolve));
  }
});

test('a closed client refuses new requests', async () => {
  const server = await sungrowServer();
  const client = clientOf(server);
  client.close();
  await assert.rejects(client.read(4999, 2), (err) => err.reason === 'closed');
  await server.close();
});
