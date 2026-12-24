// -----------------------------------------------------------------------------
// Register images of real Sungrow inverters, loaded into the fake Modbus
// server, and variants built from them.
//
// The images come from the published capability diagnoses of
// mkaiser/Sungrow-SHx-Inverter-Modbus-Home-Assistant (MIT, device-diagnosis/
// results/): real inverters read over a WiNet-S or the inverter's LAN port.
// The serial numbers were removed there and are invented here. Stored in
// test/fixtures/sungrow/ as { input: { "<wire address>": [words...] } }, null
// for a register that did not answer (the fake server then answers
// exception 2, as the inverter would).
// -----------------------------------------------------------------------------

import { readFileSync } from 'node:fs';
import { createUnit } from './fakeModbus.js';

/** The fixtures, by short name. */
export const IMAGES = {
  // SH10RS (single phase) through a WiNet-S, battery discharging at night.
  shDischarging: 'sh10rs-winet-discharging.json',
  // SH15T (three phase) through a WiNet-S, battery charging from the panels.
  shCharging: 'sh15t-winet-charging.json',
  // SH10RT-V112 on its LAN port, drawing from the grid, battery empty.
  shImporting: 'sh10rt-importing.json',
  // SH10RT-V112 without a battery (a cluster slave: no meter either).
  shNoBattery: 'sh10rt-no-battery.json',
  // SG15RT-P2 through a WiNet-S, producing, no meter.
  sgProducing: 'sg15rt-p2-winet-producing.json',
  // SG15RT on its LAN port at night, standby, no meter.
  sgStandby: 'sg15rt-standby.json',
};

/** An image as a Map(address → word), input registers. */
export function loadImage(name) {
  const { input } = JSON.parse(
    readFileSync(new URL(`../fixtures/sungrow/${IMAGES[name] ?? name}`, import.meta.url), 'utf8'),
  );
  const image = new Map();
  for (const [start, words] of Object.entries(input)) {
    words.forEach((word, index) => {
      if (word !== null) {
        image.set(Number(start) + index, word);
      }
    });
  }
  return image;
}

/** A copy with registers changed: { address: word }. */
export function patch(image, changes) {
  const next = new Map(image);
  for (const [address, word] of Object.entries(changes)) {
    if (word === null) {
      next.delete(Number(address));
    } else {
      next.set(Number(address), word & 0xffff);
    }
  }
  return next;
}

/** The two words of a 32-bit value, low word first (Sungrow's order). */
export function u32(address, value) {
  const v = value < 0 ? value + 0x100000000 : value;
  return { [address]: v & 0xffff, [address + 1]: Math.floor(v / 0x10000) & 0xffff };
}

/** The register of an image, for the expectations. */
export const word = (image, address) => image.get(address);

/** An SG with a smart meter: the meter block filled in (the fixtures have none). */
export function withMeter(image, { powerW, importKwh, exportKwh, importTodayKwh, exportTodayKwh }) {
  return patch(image, {
    ...u32(5082, powerW),
    ...u32(5092, Math.round(exportTodayKwh * 10)),
    ...u32(5094, Math.round(exportKwh * 10)),
    ...u32(5096, Math.round(importTodayKwh * 10)),
    ...u32(5098, Math.round(importKwh * 10)),
  });
}

/** A fake Modbus unit holding an image in its input registers. */
export function unitFrom(image) {
  const unit = createUnit();
  for (const [address, value] of image) {
    unit.input.set(address, value);
  }
  return unit;
}
