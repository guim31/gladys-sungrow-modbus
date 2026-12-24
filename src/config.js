// -----------------------------------------------------------------------------
// Configuration of the integration, as filled in by the user from the
// manifest `config_schema`. DEFAULT_CONFIG mirrors the manifest defaults
// (test/manifest.test.js keeps them equal); normalizeConfig() turns whatever
// the form sends into checked values, so the rest of the code never deals
// with an empty or malformed field.
// -----------------------------------------------------------------------------

export const LANGUAGE_OPTIONS = ['fr', 'en', 'de', 'es'];
// Refresh intervals offered in the form, in seconds: two or three short
// Modbus requests each. 10 to 60 s are also frequencies the core can poll at.
// Not faster than 10 s: the WiNet-S dongle is slow, and serves the
// iSolarCloud app at the same time.
export const POLL_INTERVALS_S = [10, 15, 30, 60, 120, 300];

export const DEFAULT_CONFIG = {
  host: '',
  port: 502,
  unit_id: 1,
  poll_interval: '30',
  language: 'fr',
};

/**
 * An IP address or a host name, nothing else: no scheme, no port, no path, no
 * credentials (they would end up in a log line).
 * @returns {{ host: string, valid: boolean }} host '' when empty or invalid
 */
export function parseHost(raw) {
  const text = String(raw ?? '').trim();
  if (text === '') {
    return { host: '', valid: true };
  }
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(text);
  if (ipv4) {
    return ipv4.slice(1).every((part) => Number(part) <= 255)
      ? { host: text, valid: true }
      : { host: '', valid: false };
  }
  const hostname =
    /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/i;
  return hostname.test(text) ? { host: text, valid: true } : { host: '', valid: false };
}

function integerIn(value, min, max, fallback) {
  if (value === '' || value === null || value === undefined) {
    return fallback;
  }
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
}

/**
 * @param {Record<string, unknown>} [raw] the config from the SDK
 */
export function normalizeConfig(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const { host, valid } = parseHost(source.host);
  const interval = Number(source.poll_interval ?? DEFAULT_CONFIG.poll_interval);
  return {
    host,
    invalidHost: !valid,
    port: integerIn(source.port, 1, 65535, DEFAULT_CONFIG.port),
    unitId: integerIn(source.unit_id, 1, 247, DEFAULT_CONFIG.unit_id),
    pollIntervalMs:
      (POLL_INTERVALS_S.includes(interval) ? interval : Number(DEFAULT_CONFIG.poll_interval)) *
      1000,
    language: LANGUAGE_OPTIONS.includes(source.language)
      ? source.language
      : DEFAULT_CONFIG.language,
  };
}

/** The inverter can be reached: an address is set. */
export function isConfigured(config) {
  return config.host !== '';
}

/** Two configurations read the same inverter the same way. */
export function sameTarget(a, b) {
  return a.host === b.host && a.port === b.port && a.unitId === b.unitId;
}
