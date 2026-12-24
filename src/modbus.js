// -----------------------------------------------------------------------------
// A minimal Modbus TCP client: read input registers (function 4) or holding
// registers (function 3), nothing else. The integration is read-only, so no
// write function exists at all.
//
// Built for the Sungrow inverters and their WiNet-S dongle, which accept very
// few Modbus TCP connections at once (a second client can break the first):
// - one socket, opened on the first request and kept open between cycles;
// - requests run one at a time (a queue);
// - a request that finds the socket reset after an idle period is retried
//   once on a fresh one;
// - a refused connection is not retried at every request: the next attempts
//   wait 1 s, 2 s, 4 s... up to a minute, and the requests in between fail at
//   once with the last error, so an inverter that is off costs nothing.
//
// Reference: Modbus Application Protocol Specification V1.1b3 and Modbus
// Messaging on TCP/IP Implementation Guide V1.0b (modbus.org). Adapted from
// guim31/gladys-kaco and guim31/gladys-modbus (Apache-2.0), same author.
// -----------------------------------------------------------------------------

import net from 'node:net';

export const READ_HOLDING_REGISTERS = 3;
export const READ_INPUT_REGISTERS = 4;
/** Largest read the specification allows. */
export const MAX_READ = 125;
const MAX_BACKOFF_MS = 60_000;
const BUSY_RETRY_MS = 500;

export const EXCEPTION_NAMES = {
  1: 'illegal function',
  2: 'illegal data address',
  3: 'illegal data value',
  4: 'server device failure',
  5: 'acknowledge',
  6: 'server device busy',
  10: 'gateway path unavailable',
  11: 'gateway target device failed to respond',
};

/** The device answered with a Modbus exception: it is reachable, the request is not. */
export class ModbusException extends Error {
  constructor(code) {
    super(`Modbus exception ${code} (${EXCEPTION_NAMES[code] ?? 'unknown'})`);
    this.name = 'ModbusException';
    this.code = code;
  }
}

/** The connection failed, was reset or timed out: the device is not reachable. */
export class ModbusConnectionError extends Error {
  /**
   * @param {string} message
   * @param {object} [options]
   * @param {string} [options.reason] refused | timeout | reset | unreachable | closed | garbled
   * @param {Error} [options.cause]
   */
  constructor(message, { reason = 'unreachable', cause } = {}) {
    super(message, { cause });
    this.name = 'ModbusConnectionError';
    this.reason = reason;
  }
}

/** Whether an error means "nothing answers there" rather than "bad request". */
export function isUnreachable(err) {
  if (err instanceof ModbusConnectionError) {
    return true;
  }
  // 10/11: a gateway answered, but not the device behind it.
  return err instanceof ModbusException && (err.code === 10 || err.code === 11);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The PDU of a "read registers" request (function 3 or 4). */
export function readRequest(address, count, functionCode = READ_INPUT_REGISTERS) {
  if (!Number.isInteger(count) || count < 1 || count > MAX_READ) {
    throw new RangeError(`Cannot read ${count} registers at once (1 to ${MAX_READ})`);
  }
  if (!Number.isInteger(address) || address < 0 || address + count - 1 > 0xffff) {
    throw new RangeError(`Address ${address} is out of range`);
  }
  const pdu = Buffer.alloc(5);
  pdu.writeUInt8(functionCode, 0);
  pdu.writeUInt16BE(address, 1);
  pdu.writeUInt16BE(count, 3);
  return pdu;
}

/**
 * The registers of a response PDU.
 * @throws {ModbusException} on an exception response
 */
export function parseReadResponse(response, count, functionCode = READ_INPUT_REGISTERS) {
  // Any exception, even under another function code: pymodbus answers an
  // unknown unit id with 0x80 / 0x0B, not 0x84 / 0x0B.
  if (response.length >= 2 && (response[0] & 0x80) !== 0) {
    throw new ModbusException(response[1]);
  }
  if (response.length < 2 || response[0] !== functionCode) {
    throw new Error('Unexpected Modbus response');
  }
  const bytes = response[1];
  if (bytes !== count * 2 || response.length < 2 + bytes) {
    throw new Error(`Modbus response of ${bytes} bytes for ${count} registers`);
  }
  const words = [];
  for (let i = 0; i < count; i += 1) {
    words.push(response.readUInt16BE(2 + i * 2));
  }
  return words;
}

/** Wrap a PDU in the Modbus TCP header (MBAP). */
export function encodeTcp(transactionId, unitId, pdu) {
  const header = Buffer.alloc(7);
  header.writeUInt16BE(transactionId, 0);
  header.writeUInt16BE(0, 2); // protocol id: Modbus
  header.writeUInt16BE(pdu.length + 1, 4);
  header.writeUInt8(unitId, 6);
  return Buffer.concat([header, pdu]);
}

/**
 * Take one frame off the front of a buffer.
 * @returns {{ frame: { transactionId, unitId, pdu } | null, rest: Buffer }}
 */
export function decodeTcp(buffer) {
  if (buffer.length < 7) {
    return { frame: null, rest: buffer };
  }
  const protocol = buffer.readUInt16BE(2);
  const length = buffer.readUInt16BE(4);
  if (protocol !== 0 || length < 2 || length > 254) {
    throw new Error('Not a Modbus TCP frame');
  }
  const total = 6 + length;
  if (buffer.length < total) {
    return { frame: null, rest: buffer };
  }
  return {
    frame: {
      transactionId: buffer.readUInt16BE(0),
      unitId: buffer[6],
      pdu: buffer.subarray(7, total),
    },
    rest: buffer.subarray(total),
  };
}

export class ModbusClient {
  /**
   * @param {object} options
   * @param {string} options.host
   * @param {number} options.port
   * @param {number} options.unitId
   * @param {number} [options.functionCode] 4 (input registers, Sungrow) or 3
   * @param {number} [options.timeoutMs] per request, and to connect
   * @param {Function} [options.createSocket] test seam, net.createConnection by default
   * @param {() => number} [options.now]
   */
  constructor({
    host,
    port,
    unitId,
    functionCode = READ_INPUT_REGISTERS,
    timeoutMs = 5000,
    createSocket = (options) => net.createConnection(options),
    now = () => Date.now(),
  }) {
    this.host = host;
    this.port = port;
    this.unitId = unitId;
    this.functionCode = functionCode;
    this.timeoutMs = timeoutMs;
    this.createSocket = createSocket;
    this.now = now;

    this.socket = null;
    this.connecting = null;
    this.buffer = Buffer.alloc(0);
    this.pending = null;
    this.transactionId = 0;
    this.queue = Promise.resolve();
    this.closed = false;
    this.connectFailures = 0;
    this.retryAt = 0;
    this.lastConnectError = null;
  }

  get label() {
    return `${this.host}:${this.port}`;
  }

  get isOpen() {
    return this.socket !== null;
  }

  /**
   * Read registers, in as many requests as the length needs.
   * @returns {Promise<number[]>} words 0..65535
   */
  async read(address, count) {
    const words = [];
    for (let offset = 0; offset < count; offset += MAX_READ) {
      const size = Math.min(MAX_READ, count - offset);
      words.push(
        ...(await this.request(readRequest(address + offset, size, this.functionCode), size)),
      );
    }
    return words;
  }

  /** Queue one request: it runs once the previous ones are done. */
  request(pdu, count) {
    const run = this.queue.then(() => this.exchange(pdu, count));
    this.queue = run.catch(() => {});
    return run;
  }

  async exchange(pdu, count, retried = false) {
    if (this.closed) {
      throw new ModbusConnectionError(`Connection to ${this.label} closed`, { reason: 'closed' });
    }
    const reused = this.socket !== null;
    let socket;
    try {
      socket = await this.open();
    } catch (err) {
      if (
        err instanceof ModbusConnectionError &&
        err.reason === 'reset' &&
        this.connectFailures === 1 &&
        !retried
      ) {
        // Reset as soon as connected: the dongle, which takes very few
        // clients, still holds the connection we just gave up (after a
        // timeout). It lets it go within a moment.
        await sleep(BUSY_RETRY_MS);
        this.retryAt = 0;
        return this.exchange(pdu, count, true);
      }
      throw err;
    }
    try {
      return parseReadResponse(await this.send(socket, pdu), count, this.functionCode);
    } catch (err) {
      if (err instanceof ModbusException && (err.code === 5 || err.code === 6) && !retried) {
        // Acknowledge / busy: the device asks to come back a bit later.
        await sleep(BUSY_RETRY_MS);
        return this.exchange(pdu, count, true);
      }
      if (err instanceof ModbusConnectionError && err.reason === 'reset' && !retried) {
        // The device dropped the idle connection: once more on a fresh one.
        // Reset on a fresh connection: the inverter may still hold the one
        // we just gave up.
        if (!reused) {
          await sleep(BUSY_RETRY_MS);
        }
        return this.exchange(pdu, count, true);
      }
      throw err;
    }
  }

  async open() {
    if (this.socket) {
      return this.socket;
    }
    if (this.connecting) {
      return this.connecting;
    }
    if (this.now() < this.retryAt && this.lastConnectError) {
      throw this.lastConnectError;
    }
    this.connecting = this.connect().finally(() => {
      this.connecting = null;
    });
    return this.connecting;
  }

  connect() {
    return new Promise((resolve, reject) => {
      const socket = this.createSocket({ host: this.host, port: this.port });
      const timer = setTimeout(() => {
        const err = new Error(`no answer within ${this.timeoutMs} ms`);
        err.code = 'ETIMEDOUT';
        fail(err);
      }, this.timeoutMs);
      const fail = (err) => {
        clearTimeout(timer);
        socket.removeAllListeners();
        socket.on('error', () => {});
        socket.destroy();
        this.connectFailures += 1;
        this.retryAt =
          this.now() + Math.min(1000 * 2 ** (this.connectFailures - 1), MAX_BACKOFF_MS);
        this.lastConnectError = new ModbusConnectionError(
          `Cannot connect to ${this.label}: ${describe(err)}`,
          { reason: connectReason(err), cause: err },
        );
        reject(this.lastConnectError);
      };
      socket.once('error', fail);
      socket.once('connect', () => {
        clearTimeout(timer);
        socket.removeListener('error', fail);
        socket.setNoDelay?.(true);
        socket.setKeepAlive?.(true, 30_000);
        this.connectFailures = 0;
        this.retryAt = 0;
        this.lastConnectError = null;
        this.buffer = Buffer.alloc(0);
        socket.on('data', (chunk) => this.onData(chunk));
        socket.on('error', (err) => this.onClose(err));
        socket.on('close', () => this.onClose());
        this.socket = socket;
        resolve(socket);
      });
    });
  }

  send(socket, pdu) {
    return new Promise((resolve, reject) => {
      this.transactionId = (this.transactionId + 1) & 0xffff;
      const transactionId = this.transactionId;
      const timer = setTimeout(() => {
        this.pending = null;
        // An answer that never came: the next one could be out of step.
        this.onClose();
        reject(
          new ModbusConnectionError(
            `No answer from ${this.label} (unit ${this.unitId}) within ${this.timeoutMs} ms`,
            { reason: 'timeout' },
          ),
        );
      }, this.timeoutMs);
      this.pending = {
        transactionId,
        resolve: (response) => {
          clearTimeout(timer);
          this.pending = null;
          resolve(response);
        },
        reject: (err) => {
          clearTimeout(timer);
          this.pending = null;
          reject(err);
        },
      };
      socket.write(encodeTcp(transactionId, this.unitId, pdu));
    });
  }

  onData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    try {
      for (;;) {
        const { frame, rest } = decodeTcp(this.buffer);
        this.buffer = rest;
        if (!frame) {
          return;
        }
        // A late answer to a request that timed out has another id.
        if (this.pending && frame.transactionId === this.pending.transactionId) {
          this.pending.resolve(frame.pdu);
        }
      }
    } catch (err) {
      // Not Modbus TCP (a web server on that port?): give up this connection.
      const pending = this.pending;
      this.pending = null; // rejected below as garbled, not as a lost connection
      this.onClose();
      pending?.reject(
        new ModbusConnectionError(`${this.label}: ${err.message}`, { reason: 'garbled' }),
      );
    }
  }

  onClose(err) {
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.on('error', () => {});
      this.socket.destroy();
    }
    this.socket = null;
    this.buffer = Buffer.alloc(0);
    if (this.pending) {
      this.pending.reject(
        new ModbusConnectionError(
          `Connection to ${this.label} lost${err ? `: ${describe(err)}` : ''}`,
          { reason: 'reset', cause: err },
        ),
      );
    }
  }

  /** Close for good: pending and future requests fail. */
  close() {
    this.closed = true;
    this.onClose();
  }
}

/** A short, secret-free description of a socket error. */
function describe(err) {
  return err?.code ?? err?.message ?? String(err);
}

function connectReason(err) {
  switch (err?.code) {
    case 'ECONNREFUSED':
      return 'refused';
    case 'ETIMEDOUT':
      return 'timeout';
    case 'ECONNRESET':
      return 'reset';
    default:
      return 'unreachable';
  }
}
