const URI_PATTERN = /^goethe:\/\/(command|event|query|feature|profile|schema|capability|state|device)\/[a-z0-9][a-z0-9./-]*\/v\d+$/;

export const URI = Object.freeze({
  command: Object.freeze({
    settingsChange: 'goethe://command/settings/change/v1',
    profileSelect: 'goethe://command/profile/select/v1',
    onboardingComplete: 'goethe://command/onboarding/complete/v1',
    sessionStart: 'goethe://command/session/start/v1',
    sessionUpdate: 'goethe://command/session/update/v1',
    sessionFinish: 'goethe://command/session/finish/v1',
    sessionAbandon: 'goethe://command/session/abandon/v1',
    cardReveal: 'goethe://command/card/reveal/v1',
    cardGrade: 'goethe://command/card/grade/v1',
    audioPlay: 'goethe://command/audio/play/v1',
    experimentOpt: 'goethe://command/experiment/opt/v1',
    recoveryStatus: 'goethe://command/recovery/status/v1',
    analyticsReset: 'goethe://command/analytics/reset/v1',
  }),
  event: Object.freeze({
    settingsChanged: 'goethe://event/settings/changed/v1',
    profileSelected: 'goethe://event/profile/selected/v1',
    onboardingCompleted: 'goethe://event/onboarding/completed/v1',
    sessionStarted: 'goethe://event/session/started/v1',
    sessionUpdated: 'goethe://event/session/updated/v1',
    sessionFinished: 'goethe://event/session/finished/v1',
    sessionAbandoned: 'goethe://event/session/abandoned/v1',
    cardRevealed: 'goethe://event/card/revealed/v1',
    cardGraded: 'goethe://event/card/graded/v1',
    audioPlayed: 'goethe://event/audio/played/v1',
    experimentChoice: 'goethe://event/experiment/choice/v1',
    recoveryStatus: 'goethe://event/recovery/status/v1',
    analyticsReset: 'goethe://event/analytics/reset/v1',
    stateReplaced: 'goethe://event/state/replaced/v1',
  }),
  schema: Object.freeze({
    state: 'goethe://schema/state/v5',
    card: 'goethe://schema/card/v1',
    profile: 'goethe://schema/session-profile/v1',
    feature: 'goethe://schema/feature-package/v1',
    event: 'goethe://schema/event-envelope/v1',
  }),
});

function flatten(object) {
  return Object.values(object).flatMap((value) => (
    value && typeof value === 'object' ? flatten(value) : [value]
  ));
}

export class UriRegistry {
  constructor(initialUris = flatten(URI)) {
    this.entries = new Map();
    initialUris.forEach((uri) => this.register(uri));
  }

  register(uri, metadata = {}) {
    if (!URI_PATTERN.test(uri)) throw new Error(`Nieprawidłowy identyfikator URI DSL: ${uri}`);
    const kind = uri.slice('goethe://'.length).split('/')[0];
    const existing = this.entries.get(uri);
    if (existing && metadata.owner && existing.owner && existing.owner !== metadata.owner) {
      throw new Error(`URI ${uri} jest już zarejestrowany przez ${existing.owner}.`);
    }
    this.entries.set(uri, { kind, ...existing, ...metadata });
    return uri;
  }

  assert(uri, expectedKind = null) {
    const entry = this.entries.get(uri);
    if (!entry) throw new Error(`Niezarejestrowany URI DSL: ${uri}`);
    if (expectedKind && entry.kind !== expectedKind) {
      throw new Error(`URI ${uri} ma typ ${entry.kind}, oczekiwano ${expectedKind}.`);
    }
    return entry;
  }

  has(uri) {
    return this.entries.has(uri);
  }

  list(kind = null) {
    return [...this.entries.entries()]
      .filter(([, meta]) => !kind || meta.kind === kind)
      .map(([uri, meta]) => ({ uri, ...meta }));
  }
}

export function createDefaultUriRegistry() {
  return new UriRegistry();
}
