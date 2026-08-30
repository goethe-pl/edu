import {
  DAY_MS,
  clamp,
  hashString,
  localDayKey,
  seededRandom,
  shuffle,
  startOfDay,
  uuid,
  weightedChoice,
} from './utils.js';

const BASE_INTERVALS = [1, 3, 7, 21, 60];
export const FORMAT_SECONDS = { flashcard: 25, quiz: 18, writing: 45, context: 30 };

export function isDue(progress, now = Date.now()) {
  return !progress || !progress.dueAt || Number(progress.dueAt) <= now;
}

export function dueCounts(cards, progress, now = Date.now()) {
  let due = 0;
  let fresh = 0;
  for (const card of cards) {
    const item = progress[card.id];
    if (!item || !item.attempts) fresh += 1;
    else if (isDue(item, now)) due += 1;
  }
  return { due, fresh };
}

function directionFor(card, profile, random) {
  if (card.type === 'cloze') return random() < 0.85 ? 'DE-CLOZE' : 'PL-DE';
  return weightedChoice(profile.directions || { 'PL-DE': 1 }, random) || 'PL-DE';
}

function modeFor(profile, random) {
  return weightedChoice(profile.modeMix || { flashcard: 1 }, random) || 'flashcard';
}

function bucketsBy(items, key) {
  const buckets = new Map();
  for (const item of items) {
    const bucket = item[key] || 'other';
    if (!buckets.has(bucket)) buckets.set(bucket, []);
    buckets.get(bucket).push(item);
  }
  return buckets;
}

function roundRobinBy(items, key, blockSize = 1) {
  const buckets = bucketsBy(items, key);
  const result = [];
  const names = [...buckets.keys()];
  let remaining = items.length;
  while (remaining > 0) {
    for (const name of names) {
      for (let index = 0; index < blockSize; index += 1) {
        const item = buckets.get(name).shift();
        if (!item) break;
        result.push(item);
        remaining -= 1;
      }
    }
  }
  return result;
}

function avoidRepeatedFormats(items) {
  for (let i = 1; i < items.length - 1; i += 1) {
    if (items[i].format === items[i - 1].format) {
      const swapIndex = items.findIndex((candidate, index) => index > i && candidate.format !== items[i].format);
      if (swapIndex > i) [items[i], items[swapIndex]] = [items[swapIndex], items[i]];
    }
  }
  return items;
}

function weightedAverageSeconds(profile) {
  const mix = profile.modeMix || { flashcard: 1 };
  const total = Object.values(mix).reduce((sum, value) => sum + Number(value || 0), 0) || 1;
  return Object.entries(mix).reduce(
    (sum, [mode, weight]) => sum + (FORMAT_SECONDS[mode] || 25) * Number(weight || 0) / total,
    0,
  );
}

export function observedSecondsPerCard(sessions, fallback) {
  const recent = (sessions || [])
    .filter((session) => Number(session.cards || 0) > 0 && Number(session.durationSeconds || 0) > 0)
    .slice(-20);
  if (!recent.length) return fallback;
  const cards = recent.reduce((sum, session) => sum + Number(session.cards || 0), 0);
  const seconds = recent.reduce((sum, session) => sum + Number(session.durationSeconds || 0), 0);
  return clamp(seconds / Math.max(1, cards), 10, 90);
}

export function effectiveAudioMode(profile, settings) {
  if (profile.audioPolicy === 'force-off') return 'off';
  if (profile.audioPolicy === 'force-full') return 'full';
  return settings.audioMode || profile.audio || 'off';
}

export function estimateSession(cards, profile, settings, progress, sessions = []) {
  const counts = dueCounts(cards, progress);
  const newLimit = clamp(Number(settings.newCardsPerDay ?? profile.defaultNewCards ?? 10), 0, 60);
  const available = Math.min(counts.due + Math.min(counts.fresh, newLimit), cards.length);
  const profileAverage = weightedAverageSeconds(profile);
  const averageSeconds = observedSecondsPerCard(sessions, profileAverage);
  const targetMinutes = Number(settings.targetMinutes ?? profile.defaultMinutes ?? 10);
  const timeCapacity = Math.max(1, Math.floor((targetMinutes * 60) / Math.max(10, averageSeconds)));
  const planned = Math.min(available, timeCapacity);
  const central = Math.max(1, Math.ceil(planned * averageSeconds / 60));
  return {
    ...counts,
    newLimit,
    targetMinutes,
    planned,
    available,
    estimatedMinutes: central,
    estimatedMinutesMin: Math.max(1, Math.floor(central * 0.8)),
    estimatedMinutesMax: Math.max(1, Math.ceil(central * 1.2)),
    capacity: timeCapacity,
    averageSecondsPerCard: averageSeconds,
  };
}

function orderCards(selected, profile, style, random) {
  if (profile.ordering === 'topic-block') {
    return [...selected].sort((a, b) => a.topic.localeCompare(b.topic, 'pl'));
  }
  if (profile.ordering !== 'interleaved') return selected;
  if (style === 'random') return shuffle(selected, random);
  if (style === 'blocks') return roundRobinBy(shuffle(selected, random), 'deck', 2);
  return roundRobinBy(shuffle(selected, random), 'deck', 1);
}

export function createSession(cards, profile, settings, progress, now = Date.now(), sessions = []) {
  const enabledDecks = new Set(settings.enabledDecks?.length ? settings.enabledDecks : profile.decks);
  const topic = settings.topic || 'all';
  const filtered = cards.filter((card) => enabledDecks.has(card.deck) && (topic === 'all' || card.topic === topic));
  const random = seededRandom(`${localDayKey(now)}:${profile.id}:${settings.topic}:${settings.newCardsPerDay}`);
  const due = filtered
    .filter((card) => progress[card.id]?.attempts && isDue(progress[card.id], now))
    .sort((a, b) => Number(progress[a.id]?.dueAt || 0) - Number(progress[b.id]?.dueAt || 0));
  const fresh = shuffle(filtered.filter((card) => !progress[card.id]?.attempts), random)
    .slice(0, clamp(Number(settings.newCardsPerDay ?? profile.defaultNewCards ?? 10), 0, 60));

  let selected = [...due, ...fresh];
  if (!selected.length) {
    selected = [...filtered]
      .sort((a, b) => Number(progress[a.id]?.dueAt || Infinity) - Number(progress[b.id]?.dueAt || Infinity))
      .slice(0, Math.min(10, filtered.length));
  }

  const interleavingStyle = settings.customProfile?.interleavingStyle
    || profile.interleavingStyle
    || settings.interleavingStyle
    || 'balanced';
  selected = orderCards(selected, profile, interleavingStyle, random);

  const queue = selected.map((card, index) => ({
    itemId: uuid(),
    cardId: card.id,
    format: modeFor(profile, random),
    direction: directionFor(card, profile, random),
    source: progress[card.id]?.attempts ? 'review' : 'new',
    order: index,
    attemptsInSession: 0,
  }));

  if (profile.ordering === 'interleaved' && interleavingStyle !== 'blocks') avoidRepeatedFormats(queue);

  const queueAverage = queue.length
    ? queue.reduce((sum, item) => sum + (FORMAT_SECONDS[item.format] || 25), 0) / queue.length
    : weightedAverageSeconds(profile);
  const averageSeconds = observedSecondsPerCard(sessions, queueAverage);
  const targetMinutes = Number(settings.targetMinutes ?? profile.defaultMinutes ?? 10);
  const capacity = Math.max(1, Math.floor((targetMinutes * 60) / averageSeconds));
  const limitedQueue = queue.slice(0, capacity);

  return {
    id: uuid(),
    schemaVersion: 2,
    profileId: profile.id,
    profileUri: profile.uri,
    startedAt: new Date(now).toISOString(),
    targetMinutes,
    settings: {
      topic,
      enabledDecks: [...enabledDecks],
      audioMode: effectiveAudioMode(profile, settings),
      audioPolicy: profile.audioPolicy || 'inherit',
      ttsVoiceURI: settings.ttsVoiceURI || '',
      ttsRate: Number(settings.ttsRate || 0.9),
      hints: settings.hints,
      interleavingStyle,
    },
    queue: limitedQueue,
    currentIndex: 0,
    results: [],
    revealed: false,
    userAnswer: '',
    estimatedSeconds: Math.round(limitedQueue.length * averageSeconds),
  };
}

export function scheduleForGrade(previous = {}, grade, now = Date.now()) {
  const current = {
    repetitions: Number(previous.repetitions || 0),
    ease: Number(previous.ease || 2.5),
    intervalDays: Number(previous.intervalDays || 0),
    dueAt: Number(previous.dueAt || now),
    lastGrade: Number(previous.lastGrade || 0),
    lastReviewedAt: previous.lastReviewedAt || null,
    lapses: Number(previous.lapses || 0),
    correct: Number(previous.correct || 0),
    attempts: Number(previous.attempts || 0),
  };
  const quality = clamp(Number(grade), 1, 4);
  let repetitions = current.repetitions;
  let ease = current.ease;
  let intervalDays = current.intervalDays;
  let dueAt;

  if (quality === 1) {
    repetitions = 0;
    intervalDays = 0;
    ease = clamp(ease - 0.2, 1.3, 3.2);
    dueAt = now + 3 * 60_000;
  } else if (quality === 2) {
    repetitions = Math.max(1, repetitions);
    intervalDays = current.intervalDays <= 1 ? 1 : Math.max(1, Math.round(current.intervalDays * 1.2));
    ease = clamp(ease - 0.15, 1.3, 3.2);
    dueAt = startOfDay(now) + intervalDays * DAY_MS + 12 * 60 * 60_000;
  } else {
    repetitions += 1;
    if (repetitions <= BASE_INTERVALS.length) {
      intervalDays = BASE_INTERVALS[repetitions - 1];
    } else {
      const multiplier = quality === 4 ? ease * 1.3 : ease;
      intervalDays = Math.max(current.intervalDays + 1, Math.round(current.intervalDays * multiplier));
    }
    ease = clamp(ease + (quality === 4 ? 0.15 : 0.02), 1.3, 3.2);
    dueAt = startOfDay(now) + intervalDays * DAY_MS + 12 * 60 * 60_000;
  }

  return {
    repetitions,
    ease: Number(ease.toFixed(2)),
    intervalDays,
    dueAt,
    lastGrade: quality,
    lastReviewedAt: new Date(now).toISOString(),
    lapses: current.lapses + (quality === 1 ? 1 : 0),
    correct: current.correct + (quality >= 3 ? 1 : 0),
    attempts: current.attempts + 1,
  };
}

export function previewSchedules(previous, now = Date.now()) {
  return [1, 2, 3, 4].map((grade) => scheduleForGrade(previous, grade, now));
}

export function reinsertAgain(session, item) {
  const clone = {
    ...item,
    itemId: uuid(),
    attemptsInSession: Number(item.attemptsInSession || 0) + 1,
    source: 'again',
  };
  const insertAt = Math.min(session.currentIndex + 3, session.queue.length);
  session.queue.splice(insertAt, 0, clone);
}

export function sessionSummary(session, finishedAt = Date.now()) {
  const results = session.results || [];
  const grades = results.map((result) => Number(result.grade || 0));
  const correct = results.filter((result) => result.grade >= 3).length;
  const uniqueCards = new Set(results.map((result) => result.cardId)).size;
  const durationSeconds = Math.max(1, Math.round((finishedAt - Date.parse(session.startedAt)) / 1000));
  const gradeCounts = { 1: 0, 2: 0, 3: 0, 4: 0 };
  for (const grade of grades) gradeCounts[grade] += 1;
  return {
    id: session.id,
    profileId: session.profileId,
    startedAt: session.startedAt,
    finishedAt: new Date(finishedAt).toISOString(),
    day: localDayKey(finishedAt),
    durationSeconds,
    cards: results.length,
    uniqueCards,
    correct,
    accuracy: results.length ? correct / results.length : 0,
    averageGrade: grades.length ? grades.reduce((a, b) => a + b, 0) / grades.length : 0,
    averageSecondsPerCard: results.length ? durationSeconds / results.length : 0,
    gradeCounts,
    formats: results.reduce((acc, result) => {
      acc[result.format] = (acc[result.format] || 0) + 1;
      return acc;
    }, {}),
    decks: results.reduce((acc, result) => {
      acc[result.deck] = (acc[result.deck] || 0) + 1;
      return acc;
    }, {}),
    topics: results.reduce((acc, result) => {
      acc[result.topic] = (acc[result.topic] || 0) + 1;
      return acc;
    }, {}),
    performance: results.reduce((acc, result) => {
      for (const [group, key] of [['formats', result.format], ['decks', result.deck], ['topics', result.topic]]) {
        if (!key) continue;
        acc[group][key] ||= { total: 0, correct: 0, gradeSum: 0 };
        acc[group][key].total += 1;
        acc[group][key].correct += Number(result.grade || 0) >= 3 ? 1 : 0;
        acc[group][key].gradeSum += Number(result.grade || 0);
      }
      return acc;
    }, { formats: {}, decks: {}, topics: {} }),
  };
}

export function deterministicVariant(clientId, experimentId) {
  return hashString(`${clientId}:${experimentId}`) % 2 === 0 ? 'A' : 'B';
}
