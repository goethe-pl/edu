import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import {
  createSession,
  effectiveAudioMode,
  estimateSession,
  scheduleForGrade,
  sessionSummary,
} from '../../assets/js/core/session-engine.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const cards = JSON.parse(await readFile(resolve(root, 'data/cards-b1.json'), 'utf8')).cards;
const profiles = JSON.parse(await readFile(resolve(root, 'config/profiles.json'), 'utf8')).profiles;
const profile = (id) => profiles.find((item) => item.id === id);

let progress = {};
const intervals = [];
for (let i = 0; i < 5; i += 1) {
  progress = scheduleForGrade(progress, 3, Date.UTC(2026, 7, 29));
  intervals.push(progress.intervalDays);
}
assert.deepEqual(intervals, [1, 3, 7, 21, 60]);
const again = scheduleForGrade(progress, 1, Date.UTC(2026, 7, 29));
assert.equal(again.intervalDays, 0);
assert.equal(again.repetitions, 0);

assert.equal(effectiveAudioMode(profile('office-silent'), { audioMode: 'full' }), 'off');
assert.equal(effectiveAudioMode(profile('pronunciation'), { audioMode: 'off' }), 'full');
assert.equal(effectiveAudioMode(profile('mixed-b1'), { audioMode: 'pronunciation' }), 'pronunciation');

const baseSettings = {
  enabledDecks: ['nouns', 'government', 'sentences'],
  topic: 'all',
  newCardsPerDay: 30,
  targetMinutes: 60,
  audioMode: 'pronunciation',
  ttsRate: 0.9,
  ttsVoiceURI: '',
  hints: 'normal',
};
for (const style of ['balanced', 'random', 'blocks']) {
  const session = createSession(cards, { ...profile('mixed-b1'), interleavingStyle: style }, { ...baseSettings, interleavingStyle: style }, {}, Date.UTC(2026, 7, 29));
  assert.ok(session.queue.length >= 10);
  assert.equal(session.settings.interleavingStyle, style);
  assert.ok(new Set(session.queue.map((item) => item.format)).size >= 3);
}
const balanced = createSession(cards, profile('mixed-b1'), { ...baseSettings, interleavingStyle: 'balanced' }, {}, Date.UTC(2026, 7, 29));
const deckByCard = new Map(cards.map((card) => [card.id, card.deck]));
const firstNine = balanced.queue.slice(0, 9).map((item) => deckByCard.get(item.cardId));
assert.ok(firstNine.every((deck, index) => index === 0 || deck !== firstNine[index - 1]), `nieoczekiwany układ: ${firstNine.join(',')}`);

const estimate = estimateSession(cards, profile('mixed-b1'), baseSettings, {}, [{ cards: 10, durationSeconds: 300 }]);
assert.equal(Math.round(estimate.averageSecondsPerCard), 30);
assert.ok(estimate.estimatedMinutesMin <= estimate.estimatedMinutesMax);

const summary = sessionSummary({
  id: 's1', profileId: 'mixed-b1', startedAt: new Date(Date.now() - 120000).toISOString(),
  results: [
    { cardId: 'noun-01', deck: 'nouns', topic: 'mieszkanie', format: 'writing', grade: 2 },
    { cardId: 'gov-01', deck: 'government', topic: 'podróż', format: 'quiz', grade: 4 },
  ],
});
assert.equal(summary.cards, 2);
assert.equal(summary.performance.decks.nouns.correct, 0);
assert.equal(summary.performance.decks.government.correct, 1);
assert.ok(!('results' in summary), 'podsumowanie nie powinno archiwizować pełnych odpowiedzi');
console.log('session-engine-tests: ok');
