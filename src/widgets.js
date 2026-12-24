// -----------------------------------------------------------------------------
// The "Sungrow" dashboard widget: the energy flows of the house at a glance.
// Tiles: solar power, house consumption, battery level, production today.
// A 24 h chart of the solar power. A status list: inverter state, grid
// (drawing or feeding in), battery (charging or discharging), grid energy of
// the day, time of the reading.
//
// A widget never costs a request to the inverter when the device is created:
// the content comes from the reading of the last cycle. Tiles and chart are
// bound to the published features when the device exists in Gladys (the core
// then animates them live from the states); otherwise the tiles carry the
// cached values.
//
// Budget of the core: 8 components, 6 tiles. This content uses at most
// 4 tiles + 1 chart + 1 status = 6. The chart and the detail rows each have a
// setting to hide them.
// -----------------------------------------------------------------------------

import {
  WIDGET_CHART_INTERVALS,
  WIDGET_CHART_TYPES,
  WIDGET_COLORS,
} from '@gladysassistant/integration-sdk';
import { WIDGET_MESSAGES, WIDGET_TEXT, formatNumber, localize, stateText } from './i18n.js';
import { BATTERY_FEATURES, FEATURES, batteryIds, inverterIds } from './devices.js';
import { FAULT_STATES, PRODUCING_STATES, stateName } from './sungrow.js';

export const WIDGET_KEY = 'sungrow_overview';
export const WIDGET_TTL_SECONDS = 60;

const STOPPED = new Set(['stop', 'key_stop', 'emergency_stop', 'update_failed', 'uninitialized']);

export function messageContent(message) {
  return {
    ttl_seconds: WIDGET_TTL_SECONDS,
    components: [{ type: 'text', variant: 'body', text: message }],
  };
}

export const notConfiguredContent = () => messageContent(WIDGET_MESSAGES.notConfigured);
export const noDataContent = () => messageContent(WIDGET_MESSAGES.noData);

/** A widget setting left empty (a widget placed before it existed) means "shown". */
const shown = (value) => value !== false && value !== 'false';

function clockText(ms, timeZone) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(ms));
}

/** A tile bound to a feature when Gladys has it, the cached value otherwise. */
function tile(created, { label, icon, externalId, value, unit }) {
  if (externalId && created.has(externalId)) {
    return { type: 'value', label, icon, device_feature: externalId };
  }
  if (value === null || value === undefined) {
    return null;
  }
  return { type: 'value', label, icon, value, unit };
}

const watts = (value) =>
  value === null || value === undefined ? null : Math.max(Math.round(value), 0);

function powerText(value, language) {
  return value >= 1000
    ? `${formatNumber(value / 1000, value >= 10000 ? 1 : 2, language)} kW`
    : `${Math.round(value)} W`;
}

function stateColor(name) {
  if (FAULT_STATES.has(name)) {
    return WIDGET_COLORS.DANGER;
  }
  if (PRODUCING_STATES.has(name)) {
    return name === 'running' ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.WARNING;
  }
  return STOPPED.has(name) ? WIDGET_COLORS.WARNING : WIDGET_COLORS.NEUTRAL;
}

/**
 * @param {object} input
 * @param {object} input.gladys only for the external ids
 * @param {object} input.layout
 * @param {object} input.reading the last reading
 * @param {boolean} input.reachable whether the last read succeeded
 * @param {Set<string>} input.created feature external ids of the devices in Gladys
 * @param {object} input.config
 * @param {object} [input.settings] the widget settings
 * @param {string} [input.timeZone]
 */
export function buildContent({
  gladys,
  layout,
  reading,
  reachable,
  created,
  config,
  settings = {},
  timeZone,
}) {
  const ids = inverterIds(gladys, layout, config);
  const battery = batteryIds(gladys, layout, config);
  const F = FEATURES;

  const tiles = [
    tile(created, {
      label: WIDGET_TEXT.pv,
      icon: 'sun',
      externalId: ids.feature(F.pvPower),
      value: watts(reading.pvPower),
      unit: 'W',
    }),
  ];
  if (layout.has.grid) {
    tiles.push(
      tile(created, {
        label: WIDGET_TEXT.house,
        icon: 'home',
        externalId: ids.feature(F.housePower),
        value: watts(reading.houseW),
        unit: 'W',
      }),
    );
  }
  if (layout.has.battery) {
    const level = reading.battery?.level;
    tiles.push(
      tile(created, {
        label: WIDGET_TEXT.battery,
        icon: 'battery-charging',
        externalId: battery.feature(BATTERY_FEATURES.level),
        value: level === null || level === undefined ? null : Math.round(level),
        unit: '%',
      }),
    );
  }
  tiles.push(
    tile(created, {
      label: WIDGET_TEXT.today,
      icon: 'sunrise',
      externalId: ids.feature(F.productionToday),
      value:
        reading.todayKwh === null
          ? null
          : localize((language) => formatNumber(reading.todayKwh, 1, language)),
      unit: 'kWh',
    }),
  );
  const components = tiles.filter(Boolean);

  if (shown(settings.show_chart) && created.has(ids.feature(F.pvPower))) {
    components.push({
      type: 'chart',
      title: WIDGET_TEXT.chartTitle,
      device_features: [ids.feature(F.pvPower)],
      interval: WIDGET_CHART_INTERVALS.LAST_DAY,
      chart_type: WIDGET_CHART_TYPES.AREA,
    });
  }

  components.push({
    type: 'status',
    items: statusItems({ layout, reading, reachable, settings, timeZone }),
  });
  return { ttl_seconds: WIDGET_TTL_SECONDS, components };
}

function statusItems({ layout, reading, reachable, settings, timeZone }) {
  const items = [];
  const name = stateName(reading.state);
  if (!reachable) {
    items.push({
      label: WIDGET_TEXT.state,
      value: WIDGET_TEXT.unreachable,
      icon: 'wifi-off',
      color: WIDGET_COLORS.DANGER,
    });
  } else if (reading.state !== null) {
    items.push({
      label: WIDGET_TEXT.state,
      value: stateText(name, reading.state),
      icon: FAULT_STATES.has(name) ? 'alert-triangle' : 'cpu',
      color: stateColor(name),
    });
  }
  if (layout.has.grid && reading.gridImportW !== null) {
    const importing = reading.gridImportW > 0;
    const power = importing ? reading.gridImportW : reading.gridExportW;
    items.push({
      label: WIDGET_TEXT.grid,
      value: localize((language) => {
        const verb = importing ? WIDGET_TEXT.importing : WIDGET_TEXT.exporting;
        return `${verb[language]} ${powerText(power, language)}`;
      }),
      icon: importing ? 'arrow-down-circle' : 'arrow-up-circle',
      color: importing ? WIDGET_COLORS.WARNING : WIDGET_COLORS.SUCCESS,
    });
  }
  const b = reading.battery;
  if (layout.has.battery && b && b.chargeW !== null && b.dischargeW !== null) {
    const text =
      b.chargeW > 0
        ? (language) => `${WIDGET_TEXT.charging[language]} ${powerText(b.chargeW, language)}`
        : b.dischargeW > 0
          ? (language) =>
              `${WIDGET_TEXT.discharging[language]} ${powerText(b.dischargeW, language)}`
          : (language) => WIDGET_TEXT.idle[language];
    items.push({ label: WIDGET_TEXT.battery, value: localize(text), icon: 'battery' });
  }
  if (
    shown(settings.show_details) &&
    layout.has.grid &&
    reading.importTodayKwh !== null &&
    reading.exportTodayKwh !== null
  ) {
    items.push({
      label: WIDGET_TEXT.energyToday,
      value: localize(
        (language) =>
          `↓ ${formatNumber(reading.importTodayKwh, 1, language)} · ↑ ${formatNumber(reading.exportTodayKwh, 1, language)} kWh`,
      ),
      icon: 'activity',
    });
  }
  return [
    ...items,
    { label: WIDGET_TEXT.updated, value: clockText(reading.fetchedAt, timeZone), icon: 'clock' },
  ];
}
