import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function sha256File(filePath) {
  return 'sha256:' + crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function findRegistrySrc() {
  let cur = ROOT;
  for (let i = 0; i < 6; i++) {
    const candidate = path.join(cur, 'wellmanifest', 'registry', 'src');
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return null;
}

test('projection matches source entries and sidecar hashes', () => {
  const src = JSON.parse(fs.readFileSync(path.join(ROOT, 'config/uri-catalog.json'), 'utf8'));
  const projPath = path.join(ROOT, 'config/generated/uri-catalog.projection.json');
  const metaPath = path.join(ROOT, 'config/generated/uri-catalog.projection.json.meta.json');
  const toonPath = path.join(ROOT, 'config/generated/uri-catalog.toon');
  const specPath = path.join(ROOT, 'config/uri-catalog.registry.policy');

  assert.equal(fs.existsSync(projPath), true);
  assert.equal(fs.existsSync(metaPath), true);
  assert.equal(fs.existsSync(toonPath), true);

  const proj = JSON.parse(fs.readFileSync(projPath, 'utf8'));
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));

  const expected = (src.entries.map((e) => e.uri)).sort();
  const actual = proj.entries.map((e) => e['uri']).sort();
  assert.deepEqual(actual, expected);
  assert.equal(meta.entryCount, expected.length);
  assert.equal(meta.artifactSha256, sha256File(projPath));
  assert.equal(meta.specSha256, sha256File(specPath));
  assert.equal(meta.extraArtifacts[0].artifactSha256, sha256File(toonPath));
});

test('wellmanifest-registry check passes when local standard checkout is available', () => {
  const registrySrc = findRegistrySrc();
  if (!registrySrc) return;
  const output = execFileSync(
    'python3',
    ['-m', 'wellmanifest_registry.cli', 'check', 'config/uri-catalog.registry.policy', '--root', ROOT],
    { env: { ...process.env, PYTHONPATH: registrySrc }, encoding: 'utf8' },
  );
  assert.match(output, /REGISTRY-CHECK-PASS/);
});
