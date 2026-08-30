import assert from 'node:assert/strict';
import { createDefaultUriRegistry, URI, UriRegistry } from '../../assets/js/core/uris.js';

const registry = createDefaultUriRegistry();
assert.equal(registry.assert(URI.command.cardGrade, 'command').kind, 'command');
assert.equal(registry.assert(URI.event.sessionFinished, 'event').kind, 'event');
assert.throws(() => registry.assert('goethe://command/card/grdae/v1'), /Niezarejestrowany/);
assert.throws(() => registry.register('not-an-uri'), /Nieprawidłowy/);
registry.register('goethe://capability/test/v1', { owner: 'test' });
assert.ok(registry.has('goethe://capability/test/v1'));
assert.throws(() => registry.register('goethe://capability/test/v1', { owner: 'other' }), /już zarejestrowany/);
const empty = new UriRegistry([]);
empty.register('goethe://command/example/run/v1');
assert.equal(empty.list('command').length, 1);
console.log('uri-registry-tests: ok');
