import { debounce, localDayKey, nowIso, randomSecret, safeJsonParse, uuid } from './utils.js';
import { URI } from './uris.js';
import {
  APP_VERSION,
  CURRENT_SCHEMA_VERSION,
  DEVICE_SECRET_KEY,
  LEGACY_KEYS,
  PREVIOUS_STATE_KEYS,
  STATE_KEY,
  createInitialState,
  migrateState,
  scoreLegacyCandidate,
} from './state-migrations.js';

export { STATE_KEY, DEVICE_SECRET_KEY };

function loadStoredState() {
  const current = safeJsonParse(localStorage.getItem(STATE_KEY));
  if (current) return { value: current, key: STATE_KEY };

  for (const key of PREVIOUS_STATE_KEYS) {
    const value = safeJsonParse(localStorage.getItem(key));
    if (value) return { value, key };
  }

  const candidates = [];
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i);
    if (!key || key === STATE_KEY || key === DEVICE_SECRET_KEY) continue;
    const value = safeJsonParse(localStorage.getItem(key));
    const score = scoreLegacyCandidate(key, value);
    if (score > 0) candidates.push({ key, value, score });
  }
  for (const key of LEGACY_KEYS) {
    const value = safeJsonParse(localStorage.getItem(key));
    if (value) candidates.push({ key, value, score: scoreLegacyCandidate(key, value) + 5 });
  }
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0] || { value: null, key: 'fresh' };
}

export class EventStore extends EventTarget {
  constructor(uriRegistry = null) {
    super();
    this.uriRegistry = uriRegistry;
    this.commandHandlers = new Map();
    const stored = loadStoredState();
    this.state = migrateState(stored.value || createInitialState(), { sourceKey: stored.key });
    this.deviceSecret = localStorage.getItem(DEVICE_SECRET_KEY) || randomSecret(32);
    localStorage.setItem(DEVICE_SECRET_KEY, this.deviceSecret);
    this.persist = debounce(() => this.persistNow(), 120);
    this.persistNow();
  }

  getState() {
    return this.state;
  }

  getDeviceSecret() {
    return this.deviceSecret;
  }

  registerCommand(uri, handler, owner = 'extension') {
    this.uriRegistry?.register(uri, { owner, kind: 'command' });
    if (this.commandHandlers.has(uri)) throw new Error(`Polecenie ${uri} jest już zarejestrowane.`);
    this.commandHandlers.set(uri, handler);
    return () => this.commandHandlers.delete(uri);
  }

  replaceState(nextState, source = 'restore') {
    const currentClientId = this.state.meta.clientId;
    this.state = migrateState(nextState, { sourceKey: source });
    this.state.meta.clientId = currentClientId || this.state.meta.clientId;
    this.state.meta.updatedAt = nowIso();
    this.state.meta.localRevision += 1;
    this.appendEvent(URI.event.stateReplaced, { source }, false);
    this.persistNow();
    this.emit('state-replaced', { source });
  }

  dispatch(commandUri, payload = {}) {
    this.uriRegistry?.assert(commandUri, 'command');
    const custom = this.commandHandlers.get(commandUri);
    const event = custom ? custom(this.state, payload) : this.reduceCommand(commandUri, payload);
    if (!event) return null;
    this.uriRegistry?.assert(event.uri, 'event');
    this.appendEvent(event.uri, event.payload, event.analytics !== false);
    this.state.meta.updatedAt = nowIso();
    this.state.meta.localRevision += 1;
    this.persist();
    this.emit('changed', { commandUri, event });
    return event;
  }

  reduceCommand(uri, payload) {
    switch (uri) {
      case URI.command.settingsChange:
        this.state.settings = { ...this.state.settings, ...payload };
        return { uri: URI.event.settingsChanged, payload };
      case URI.command.profileSelect:
        this.state.settings.selectedProfile = payload.profileId;
        return { uri: URI.event.profileSelected, payload };
      case URI.command.onboardingComplete:
        this.state.settings.onboardingSeen = true;
        return { uri: URI.event.onboardingCompleted, payload };
      case URI.command.sessionStart:
        this.state.activeSession = payload.session;
        return {
          uri: URI.event.sessionStarted,
          payload: {
            sessionId: payload.session.id,
            profileId: payload.session.profileId,
            plannedCards: payload.session.queue.length,
            targetMinutes: payload.session.targetMinutes,
            interleavingStyle: payload.session.settings?.interleavingStyle || null,
          },
        };
      case URI.command.sessionUpdate:
        this.state.activeSession = payload.session;
        return { uri: URI.event.sessionUpdated, payload: { sessionId: payload.session.id }, analytics: false };
      case URI.command.cardReveal:
        return { uri: URI.event.cardRevealed, payload };
      case URI.command.cardGrade: {
        const { cardId, progress } = payload;
        this.state.progress[cardId] = { ...(this.state.progress[cardId] || {}), ...progress };
        return { uri: URI.event.cardGraded, payload };
      }
      case URI.command.sessionFinish:
        this.state.sessions.push(payload.summary);
        this.state.sessions = this.state.sessions.slice(-365);
        this.state.activeSession = null;
        return { uri: URI.event.sessionFinished, payload: payload.summary };
      case URI.command.sessionAbandon:
        this.state.activeSession = null;
        return { uri: URI.event.sessionAbandoned, payload };
      case URI.command.audioPlay:
        return { uri: URI.event.audioPlayed, payload };
      case URI.command.experimentOpt:
        this.state.analytics.experiment = { ...this.state.analytics.experiment, ...payload };
        return { uri: URI.event.experimentChoice, payload };
      case URI.command.recoveryStatus:
        this.state.recovery = { ...this.state.recovery, ...payload };
        return { uri: URI.event.recoveryStatus, payload, analytics: false };
      case URI.command.analyticsReset:
        this.state.analytics.events = [];
        this.state.sessions = [];
        return { uri: URI.event.analyticsReset, payload: {}, analytics: false };
      default:
        throw new Error(`Nieznane polecenie: ${uri}`);
    }
  }

  appendEvent(uri, payload, includeInAnalytics = true) {
    if (!includeInAnalytics) return;
    const event = {
      id: uuid(),
      uri,
      schemaUri: 'goethe://schema/event-envelope/v1',
      at: nowIso(),
      day: localDayKey(),
      payload,
    };
    this.state.analytics.events.push(event);
    this.state.analytics.events = this.state.analytics.events.slice(-3000);
  }

  persistNow() {
    try {
      this.state.meta.schemaVersion = CURRENT_SCHEMA_VERSION;
      this.state.meta.schemaUri = 'goethe://schema/state/v5';
      this.state.meta.appVersion = APP_VERSION;
      localStorage.setItem(STATE_KEY, JSON.stringify(this.state));
    } catch (error) {
      this.emit('storage-error', { message: error.message });
    }
  }

  exportState() {
    return {
      format: 'goethe-state',
      version: CURRENT_SCHEMA_VERSION,
      schemaUri: 'goethe://schema/state/v5',
      appVersion: APP_VERSION,
      exportedAt: nowIso(),
      state: this.state,
    };
  }

  importState(document) {
    if (!document || typeof document !== 'object') throw new Error('Nieprawidłowy plik kopii.');
    this.replaceState(document, 'file-import');
  }

  emit(type, detail = {}) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }
}
