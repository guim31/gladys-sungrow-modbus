// -----------------------------------------------------------------------------
// Every text Gladys shows exists in the four languages of its interface
// (English, French, German, Spanish): the manifest, the text tables of the
// code and the documentation. German says "du", never the polite "Sie".
// -----------------------------------------------------------------------------

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { LANGUAGE_OPTIONS } from '../src/config.js';
import {
  DEVICE_NAMES,
  FAULT_TEXTS,
  FEATURE_NAMES,
  LANGUAGES,
  MESSAGES,
  SCENE_ERRORS,
  STATE_TEXTS,
  WIDGET_MESSAGES,
  WIDGET_TEXT,
  stateText,
} from '../src/i18n.js';
import { FAULT_STATES, STATES } from '../src/sungrow.js';

const manifest = JSON.parse(
  await readFile(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
);

const LANGS = ['en', 'fr', 'de', 'es'];
const POLITE_GERMAN = /(?<!\p{L})(Sie|Ihr|Ihre|Ihren|Ihrem|Ihrer|Ihres)(?!\p{L})/u;

// Upper bounds, in characters: what the Gladys interface shows without cutting.
const MAX = {
  catalog: 100,
  widgetLabel: 30,
  label: 60,
  placeholder: 60,
  description: 400,
  message: 200,
  featureName: 40,
  status: 40,
  short: 40,
};

const sorted = (keys) => [...keys].sort();

/** Checks one multi-language object; returns its problems. */
function problems(value, path, max) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return [`${path} must be a multi-language object`];
  }
  const found = [];
  if (JSON.stringify(sorted(Object.keys(value))) !== JSON.stringify(sorted(LANGS))) {
    found.push(`${path} has [${Object.keys(value)}], expected exactly [${LANGS}]`);
  }
  for (const [lang, text] of Object.entries(value)) {
    if (typeof text !== 'string' || text.trim() === '') {
      found.push(`${path}.${lang} is empty`);
      continue;
    }
    if (text.length > max) {
      found.push(`${path}.${lang} has ${text.length} characters (${max} at most)`);
    }
    if (lang === 'de' && POLITE_GERMAN.test(text)) {
      found.push(`${path}.${lang} uses the polite form: "${text}"`);
    }
  }
  return found;
}

/** A table of texts, functions called with sample arguments. */
function tableProblems(table, name, max, sample = []) {
  return Object.entries(table).flatMap(([key, value]) =>
    problems(typeof value === 'function' ? value(...sample) : value, `${name}.${key}`, max),
  );
}

/** Every multi-language object of the manifest, with its length limit. */
function manifestTexts(root) {
  const texts = [];
  const walk = (value, path, key) => {
    if (Array.isArray(value)) {
      value.forEach((item, index) => walk(item, `${path}[${index}]`, key));
      return;
    }
    if (!value || typeof value !== 'object') {
      return;
    }
    const isText =
      ['label', 'description', 'placeholder'].includes(key) ||
      Object.keys(value).some((child) => LANGS.includes(child));
    if (isText) {
      const max =
        path === 'manifest.description' || /^manifest\.widgets\[\d+\]\.description$/.test(path)
          ? MAX.catalog
          : /^manifest\.widgets\[\d+\]\.label$/.test(path)
            ? MAX.widgetLabel
            : (MAX[key] ?? MAX.label);
      texts.push({ path, value, max });
      return;
    }
    for (const [child, item] of Object.entries(value)) {
      walk(item, `${path}.${child}`, child);
    }
  };
  walk(root, 'manifest', null);
  return texts;
}

test('the configuration offers the four languages', () => {
  assert.deepEqual(sorted(LANGUAGES), sorted(LANGS));
  assert.deepEqual(sorted(LANGUAGE_OPTIONS), sorted(LANGS));
  const field = manifest.config_schema.find((f) => f.key === 'language');
  assert.deepEqual(sorted(field.options.map((o) => o.value)), sorted(LANGS));
});

test('every text of the manifest is in English, French, German and Spanish', () => {
  const texts = manifestTexts(manifest);
  assert.ok(texts.length >= 60, `only ${texts.length} texts found in the manifest`);
  const found = texts.flatMap(({ path, value, max }) => problems(value, path, max));
  assert.deepEqual(found, []);
});

test('device and feature names exist in every language and fit', () => {
  assert.deepEqual(
    [
      ...tableProblems(DEVICE_NAMES, 'DEVICE_NAMES', MAX.featureName, ['Sungrow SH10RT-V112']),
      ...tableProblems(FEATURE_NAMES, 'FEATURE_NAMES', MAX.featureName),
    ],
    [],
  );
});

test('every inverter state and every fault has a text in every language', () => {
  for (const name of Object.values(STATES)) {
    assert.ok(STATE_TEXTS[name], `state ${name} has no text`);
  }
  for (const key of FAULT_STATES) {
    assert.ok(FAULT_TEXTS[key], `fault ${key} has no text`);
  }
  assert.deepEqual(
    [
      ...tableProblems(STATE_TEXTS, 'STATE_TEXTS', MAX.status),
      ...tableProblems(FAULT_TEXTS, 'FAULT_TEXTS', MAX.status),
      ...problems(stateText('unknown', 0x1800), 'stateText(0x1800)', MAX.status),
    ],
    [],
  );
  assert.equal(stateText(null, 0x1800).fr, 'État 0x1800');
});

test('connection, action and scene messages exist in every language', () => {
  const found = [
    ...tableProblems(MESSAGES, 'MESSAGES', MAX.message, [
      {
        model: 'SH10RT-V112',
        serial: 'A2220000003',
        battery: true,
        pvPower: 10000,
        state: STATE_TEXTS.emergency_charging,
      },
    ]),
    ...problems(
      MESSAGES.found({
        model: 'Sungrow 0x0E99',
        serial: '',
        battery: false,
        pvPower: null,
        state: stateText(null, 0x1800),
      }),
      'MESSAGES.found (unknown model)',
      MAX.message,
    ),
    ...tableProblems(SCENE_ERRORS, 'SCENE_ERRORS', MAX.message),
  ];
  assert.deepEqual(found, []);
});

test('widget texts exist in every language and fit', () => {
  assert.deepEqual(
    [
      ...tableProblems(WIDGET_TEXT, 'WIDGET_TEXT', MAX.short, [3]),
      ...tableProblems(WIDGET_MESSAGES, 'WIDGET_MESSAGES', MAX.message),
    ],
    [],
  );
});

test('the four docs exist with the same sections', async () => {
  const sections = {};
  for (const lang of LANGS) {
    const text = await readFile(new URL(`../docs/${lang}.md`, import.meta.url), 'utf8');
    assert.ok(text.length >= 300, `docs/${lang}.md is too short for the store`);
    sections[lang] = text.split('\n').filter((line) => /^#{1,3} /.test(line)).length;
    if (lang === 'de') {
      assert.doesNotMatch(text, POLITE_GERMAN, 'docs/de.md uses the polite form');
    }
  }
  for (const lang of LANGS) {
    assert.equal(sections[lang], sections.en, `docs/${lang}.md has not the sections of en.md`);
  }
});

test('the guard catches a missing language, an empty text and the polite German form', () => {
  assert.equal(problems({ en: 'a', fr: 'a', de: 'a' }, 'x', 60).length, 1);
  assert.equal(problems({ en: 'a', fr: 'a', de: '', es: 'a' }, 'x', 60).length, 1);
  assert.equal(problems({ en: 'a', fr: 'a', de: 'a'.repeat(61), es: 'a' }, 'x', 60).length, 1);
  for (const polite of ['Prüfen Sie', 'Ihr Gerät', 'Ihre IP', 'mit Ihrem']) {
    assert.equal(problems({ en: 'a', fr: 'a', de: polite, es: 'a' }, 'x', 60).length, 1, polite);
  }
  assert.deepEqual(
    problems({ en: 'a', fr: 'a', de: 'Siebenschläfer, ihre', es: 'a' }, 'x', 60),
    [],
  );
});
