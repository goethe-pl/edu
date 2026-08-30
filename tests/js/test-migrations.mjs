import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { CURRENT_SCHEMA_VERSION, migrateState } from '../../assets/js/core/state-migrations.js';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = async (name) => JSON.parse(await readFile(resolve(here, '../fixtures', name), 'utf8'));

const v4 = await fixture('state-v4.json');
const migrated = migrateState(v4, { sourceKey: 'goethe://state/v4' });
assert.equal(migrated.meta.schemaVersion, CURRENT_SCHEMA_VERSION);
assert.equal(migrated.meta.appVersion, '4.1.0');
assert.equal(migrated.settings.theme, 'dark');
assert.equal(migrated.settings.ttsRate, 0.9);
assert.equal(migrated.settings.interleavingStyle, 'balanced');
assert.equal(migrated.settings.weeklyGoalDays, 5);
assert.equal(migrated.progress['noun-01'].intervalDays, 3);
assert.equal(migrated.meta.migrationHistory.at(-1).to, 5);

const secondPass = migrateState(migrated, { sourceKey: 'second-pass' });
assert.equal(secondPass.meta.migrationHistory.length, migrated.meta.migrationHistory.length, 'migracja ma być idempotentna');
assert.deepEqual(secondPass.progress, migrated.progress);

const legacy = await fixture('legacy-karteikasten.json');
const fromLegacy = migrateState(legacy, { sourceKey: 'karteikasten.b1.v1' });
assert.equal(fromLegacy.meta.schemaVersion, 5);
assert.equal(fromLegacy.settings.newCardsPerDay, 5);
assert.equal(fromLegacy.progress['noun-01'].repetitions, 3);
assert.equal(fromLegacy.progress['noun-01'].intervalDays, 7);
assert.equal(fromLegacy.progress['noun-01'].ease, 2.35);

const clamped = migrateState({ ...migrated, settings: { ...migrated.settings, ttsRate: 99, weeklyGoalDays: 99 } });
assert.equal(clamped.settings.ttsRate, 1.4);
assert.equal(clamped.settings.weeklyGoalDays, 7);

assert.throws(() => migrateState({ meta: { schemaVersion: 99 } }), /nowszy schemat/);
console.log('migration-tests: ok');
