import { nowIso, uuid } from './utils.js';

export const APP_VERSION = '4.1.0';
export const CURRENT_SCHEMA_VERSION = 5;
export const STATE_KEY = 'goethe://state/v5';
export const PREVIOUS_STATE_KEYS = ['goethe://state/v4'];
export const DEVICE_SECRET_KEY = 'goethe://device/secret/v1';
export const LEGACY_KEYS = [
  'karteikasten.b1.v1',
  'karteikasten-b1-state',
  'karteikasten_b1_state',
  'karteikasten-state',
  'b1-trainer-state',
  'goethe-state',
];

export function createInitialState(now = nowIso()) {
  return {
    meta: {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      schemaUri: 'goethe://schema/state/v5',
      appVersion: APP_VERSION,
      createdAt: now,
      updatedAt: now,
      localRevision: 0,
      migratedFrom: null,
      migrationHistory: [],
      clientId: uuid(),
    },
    settings: {
      theme: 'system',
      selectedProfile: 'mixed-b1',
      newCardsPerDay: 10,
      targetMinutes: 10,
      audioMode: 'pronunciation',
      ttsVoiceURI: '',
      ttsRate: 0.9,
      topic: 'all',
      enabledDecks: ['nouns', 'government', 'sentences'],
      hints: 'normal',
      interleavingStyle: 'balanced',
      onboardingSeen: false,
      customProfile: null,
      autoSync: true,
      askForLocation: false,
      reducedMotion: 'system',
      weeklyGoalDays: 5,
      weeklyGoalCards: 10,
    },
    progress: {},
    activeSession: null,
    sessions: [],
    analytics: {
      events: [],
      experiment: {
        optedIn: false,
        id: null,
        variant: null,
        assignedAt: null,
      },
    },
    recovery: {
      serverRevision: 0,
      lastSyncAt: null,
      status: 'local-only',
      profileHint: null,
      devices: [],
      risk: null,
    },
    legacyArchive: null,
  };
}

export function normalizeProgress(item = {}) {
  const interval = Number(item.intervalDays ?? item.interval ?? item.ivl ?? item.days ?? 0) || 0;
  const dueRaw = item.dueAt ?? item.nextReview ?? item.due ?? item.nextDue;
  const dueAt = typeof dueRaw === 'number'
    ? (dueRaw < 10_000_000_000 ? dueRaw * 1000 : dueRaw)
    : (Date.parse(dueRaw) || Date.now());
  return {
    repetitions: Number(item.repetitions ?? item.reps ?? item.n ?? item.stage ?? 0) || 0,
    ease: Number(item.ease ?? item.ef ?? item.easeFactor ?? 2.5) || 2.5,
    intervalDays: interval,
    dueAt,
    lastGrade: Number(item.lastGrade ?? item.quality ?? item.rating ?? 0) || 0,
    lastReviewedAt: item.lastReviewedAt ?? item.reviewedAt ?? null,
    lapses: Number(item.lapses ?? item.againCount ?? 0) || 0,
    correct: Number(item.correct ?? 0) || 0,
    attempts: Number(item.attempts ?? item.reviews ?? 0) || 0,
  };
}

export function scoreLegacyCandidate(key, value) {
  if (!value || typeof value !== 'object') return 0;
  let score = /karteikasten|b1|goethe/i.test(key) ? 4 : 0;
  for (const marker of ['progress', 'cards', 'settings', 'session', 'sessions', 'deckProgress', 'reviews']) {
    if (marker in value) score += 2;
  }
  return score;
}

function mapLegacyProgress(source) {
  const candidates = [source.progress, source.deckProgress, source.cards, source.reviews].filter(Boolean);
  const result = {};
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      for (const item of candidate) {
        const id = item?.id ?? item?.cardId ?? item?.key;
        if (id) result[id] = normalizeProgress(item);
      }
    } else if (candidate && typeof candidate === 'object') {
      for (const [id, item] of Object.entries(candidate)) result[id] = normalizeProgress(item);
    }
  }
  return result;
}

function legacyToV4(source, sourceKey) {
  const state = createInitialState();
  const legacySettings = source.settings || source.preferences || {};
  state.settings.newCardsPerDay = Number(
    legacySettings.newCardsPerDay ?? legacySettings.dailyLimit ?? source.newPerDay ?? source.dailyLimit ?? 10,
  ) || 10;
  state.settings.theme = legacySettings.theme || source.theme || 'system';
  state.progress = mapLegacyProgress(source);
  state.meta.schemaVersion = 4;
  state.meta.schemaUri = 'goethe://schema/state/v4';
  state.meta.migratedFrom = {
    key: sourceKey,
    at: nowIso(),
    importedProgress: Object.keys(state.progress).length,
  };
  state.legacyArchive = { key: sourceKey, importedAt: nowIso(), raw: source };
  return state;
}

function migrateV4ToV5(value) {
  const migrated = structuredClone(value);
  migrated.settings = {
    ...(migrated.settings || {}),
    ttsVoiceURI: migrated.settings?.ttsVoiceURI || '',
    ttsRate: Number(migrated.settings?.ttsRate || 0.9),
    interleavingStyle: migrated.settings?.interleavingStyle || 'balanced',
    weeklyGoalDays: Number(migrated.settings?.weeklyGoalDays || 5),
    weeklyGoalCards: Number(migrated.settings?.weeklyGoalCards || 10),
  };
  migrated.meta = { ...(migrated.meta || {}), schemaVersion: 5, schemaUri: 'goethe://schema/state/v5' };
  return migrated;
}

function normalizeStateV5(value) {
  const base = createInitialState(value?.meta?.createdAt || nowIso());
  const merged = {
    ...base,
    ...value,
    meta: {
      ...base.meta,
      ...(value.meta || {}),
      schemaVersion: CURRENT_SCHEMA_VERSION,
      schemaUri: 'goethe://schema/state/v5',
      appVersion: APP_VERSION,
      migrationHistory: Array.isArray(value.meta?.migrationHistory) ? value.meta.migrationHistory.slice(-20) : [],
    },
    settings: { ...base.settings, ...(value.settings || {}) },
    progress: {},
    analytics: {
      ...base.analytics,
      ...(value.analytics || {}),
      experiment: { ...base.analytics.experiment, ...(value.analytics?.experiment || {}) },
      events: Array.isArray(value.analytics?.events) ? value.analytics.events.slice(-3000) : [],
    },
    recovery: { ...base.recovery, ...(value.recovery || {}) },
    sessions: Array.isArray(value.sessions) ? value.sessions.slice(-365) : [],
  };
  for (const [id, item] of Object.entries(value.progress && typeof value.progress === 'object' ? value.progress : {})) {
    merged.progress[id] = normalizeProgress(item);
  }
  merged.settings.ttsRate = Math.min(1.4, Math.max(0.6, Number(merged.settings.ttsRate || 0.9)));
  merged.settings.weeklyGoalDays = Math.min(7, Math.max(1, Number(merged.settings.weeklyGoalDays || 5)));
  merged.settings.weeklyGoalCards = Math.min(100, Math.max(1, Number(merged.settings.weeklyGoalCards || 10)));
  return merged;
}

export function migrateState(input, { sourceKey = 'unknown' } = {}) {
  const wrapped = input?.format === 'goethe-state' ? input.state : input;
  let value = wrapped && typeof wrapped === 'object' ? structuredClone(wrapped) : createInitialState();
  let version = Number(value.meta?.schemaVersion || 0);
  const history = [];

  if (!version || (!value.progress && (value.cards || value.reviews || value.deckProgress))) {
    value = legacyToV4(value, sourceKey);
    version = 4;
    history.push({ from: 'legacy', to: 4, sourceKey, at: nowIso() });
  }
  if (version < 4) {
    value = legacyToV4(value, sourceKey);
    history.push({ from: version, to: 4, sourceKey, at: nowIso() });
    version = 4;
  }
  if (version === 4) {
    value = migrateV4ToV5(value);
    history.push({ from: 4, to: 5, sourceKey, at: nowIso() });
    version = 5;
  }
  if (version > CURRENT_SCHEMA_VERSION) {
    throw new Error(`Stan ma nowszy schemat v${version}; ta aplikacja obsługuje maksymalnie v${CURRENT_SCHEMA_VERSION}.`);
  }

  const normalized = normalizeStateV5(value);
  if (history.length) {
    const existing = normalized.meta.migrationHistory || [];
    normalized.meta.migrationHistory = [...existing, ...history].slice(-20);
    normalized.meta.updatedAt = nowIso();
  }
  return normalized;
}
