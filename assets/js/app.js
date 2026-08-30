import { ApiClient } from './core/api-client.js';
import { EventStore } from './core/event-store.js';
import { FeatureRegistry } from './core/feature-registry.js';
import { createSession } from './core/session-engine.js';
import { escapeHtml } from './core/utils.js';
import { createDefaultUriRegistry } from './core/uris.js';

async function loadJson(path) {
  const response = await fetch(path, { cache: 'no-store' });
  if (!response.ok) throw new Error(`Nie można wczytać ${path} (${response.status}).`);
  return response.json();
}

class GoetheApp {
  constructor(cards, profiles) {
    this.cards = cards;
    this.profiles = profiles;
    this.uriRegistry = createDefaultUriRegistry();
    this.services = new Map();
    this.store = new EventStore(this.uriRegistry);
    this.api = new ApiClient(this.store);
    this.registry = new FeatureRegistry(this, this.uriRegistry);
    this.session = this.store.getState().activeSession;
    this.currentScreen = 'dashboard';
    this.ui = {
      showScreen: (id) => this.showScreen(id),
      isScreen: (id) => this.currentScreen === id,
      toast: (message, type = 'info') => this.toast(message, type),
    };
  }

  async init() {
    this.bindShell();
    this.applyTheme();
    this.renderShellState();
    await this.registry.load('./config/features.json');
    this.renderShellState();
    if (this.session) document.querySelector('#resume-session').hidden = false;
    this.store.addEventListener('changed', () => this.renderShellState());
    this.store.addEventListener('state-replaced', () => {
      this.session = this.store.getState().activeSession;
      this.applyTheme();
      this.renderShellState();
    });
    this.store.addEventListener('storage-error', () => this.toast('Przeglądarka odmówiła zapisu lokalnego. Wyeksportuj kopię bezpieczeństwa.', 'warning'));
    this.showScreen(this.session ? 'dashboard' : 'dashboard', { push: false });
    document.documentElement.classList.add('app-ready');
  }

  bindShell() {
    document.querySelectorAll('[data-screen-link]').forEach((button) => button.addEventListener('click', () => {
      const id = button.dataset.screenLink;
      if (id === 'analytics') this.analytics?.renderStats();
      if (id === 'recovery') this.recovery?.listDevices().catch(() => {});
      this.showScreen(id);
    }));

    document.querySelectorAll('[data-theme-choice]').forEach((button) => button.addEventListener('click', () => {
      this.store.dispatch('goethe://command/settings/change/v1', { theme: button.dataset.themeChoice });
      this.applyTheme();
    }));

    const media = matchMedia('(prefers-color-scheme: dark)');
    media.addEventListener?.('change', () => {
      if (this.store.getState().settings.theme === 'system') this.applyTheme();
    });

    addEventListener('popstate', (event) => {
      const id = event.state?.screen || location.hash.replace('#', '') || 'dashboard';
      this.showScreen(id, { push: false });
    });

    document.querySelector('#skip-to-content').addEventListener('click', () => document.querySelector('main').focus());
  }

  applyTheme() {
    const selected = this.store.getState().settings.theme || 'system';
    const effective = selected === 'system'
      ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
      : selected;
    document.documentElement.dataset.theme = effective;
    document.documentElement.style.colorScheme = effective;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', effective === 'dark' ? '#101512' : '#f5f2e9');
    document.querySelectorAll('[data-theme-choice]').forEach((button) => {
      const active = button.dataset.themeChoice === selected;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
  }

  renderShellState() {
    const state = this.store.getState();
    const active = Boolean(state.activeSession || this.session);
    const resume = document.querySelector('#resume-session');
    if (resume) resume.hidden = !active;
    document.querySelector('#header-streak').textContent = String(this.calculateStreak());
    const syncIcon = document.querySelector('#header-sync-state');
    if (syncIcon) {
      syncIcon.dataset.state = navigator.onLine ? state.recovery.status : 'offline';
      syncIcon.title = navigator.onLine
        ? (state.recovery.status === 'connected' ? 'Anonimowy sejf połączony' : 'Zapis lokalny')
        : 'Tryb offline';
    }
    this.applyTheme();
  }

  calculateStreak() {
    const days = new Set(this.store.getState().sessions.map((session) => session.day));
    let result = 0;
    const date = new Date();
    if (!days.has(this.dayKey(date))) date.setDate(date.getDate() - 1);
    while (days.has(this.dayKey(date))) {
      result += 1;
      date.setDate(date.getDate() - 1);
    }
    return result;
  }

  dayKey(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  profileForSession() {
    const state = this.store.getState();
    let profile = this.profiles.find((item) => item.id === state.settings.selectedProfile) || this.profiles[0];
    profile = structuredClone(profile);
    if (state.settings.customProfile) {
      profile.modeMix = { ...profile.modeMix, ...state.settings.customProfile.modeMix };
      profile.ordering = state.settings.customProfile.ordering || profile.ordering;
      profile.interleavingStyle = state.settings.customProfile.interleavingStyle || profile.interleavingStyle;
    }
    if (this.experiments) profile = this.experiments.profileOverride(profile);
    return profile;
  }

  startSession() {
    if (this.session && this.session.currentIndex < this.session.queue.length) {
      const replace = confirm('Masz niedokończoną sesję. Rozpocząć nową i zastąpić poprzednią?');
      if (!replace) {
        this.resumeSession();
        return;
      }
      this.store.dispatch('goethe://command/session/abandon/v1', { sessionId: this.session.id, reason: 'replaced' });
    }
    const state = this.store.getState();
    const profile = this.profileForSession();
    this.session = createSession(this.cards, profile, state.settings, state.progress, Date.now(), state.sessions);
    if (!this.session.queue.length) {
      this.toast('Brak kart dla wybranych filtrów. Włącz inną talię lub temat.', 'warning');
      return;
    }
    this.store.dispatch('goethe://command/session/start/v1', { session: this.session });
    this.modes.start();
  }

  resumeSession() {
    this.session = this.store.getState().activeSession || this.session;
    if (!this.session || this.session.currentIndex >= this.session.queue.length) {
      this.toast('Nie ma niedokończonej sesji.', 'info');
      return;
    }
    this.modes.start();
  }

  persistSession() {
    if (!this.session) return;
    this.store.dispatch('goethe://command/session/update/v1', { session: this.session });
  }

  showScreen(id, { push = true } = {}) {
    const screen = document.querySelector(`[data-screen="${CSS.escape(id)}"]`);
    if (!screen) return;
    this.currentScreen = id;
    document.querySelectorAll('[data-screen]').forEach((element) => {
      const active = element === screen;
      element.hidden = !active;
      element.classList.toggle('is-active', active);
    });
    document.querySelectorAll('[data-screen-link]').forEach((button) => {
      const active = button.dataset.screenLink === id;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-current', active ? 'page' : 'false');
    });
    document.body.classList.toggle('learning-active', id === 'learn');
    if (push && location.hash !== `#${id}`) history.pushState({ screen: id }, '', `#${id}`);
    requestAnimationFrame(() => screen.querySelector('h1, h2, [data-screen-heading]')?.focus?.({ preventScroll: true }));
    scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }

  toast(message, type = 'info') {
    const region = document.querySelector('#toast-region');
    const item = document.createElement('div');
    item.className = `toast toast-${type}`;
    item.setAttribute('role', type === 'warning' ? 'alert' : 'status');
    item.innerHTML = `<span>${escapeHtml(message)}</span><button type="button" aria-label="Zamknij">×</button>`;
    item.querySelector('button').addEventListener('click', () => item.remove());
    region.append(item);
    setTimeout(() => item.remove(), 6000);
  }
}

async function bootstrap() {
  try {
    const [cardsDocument, profilesDocument] = await Promise.all([
      loadJson('./data/cards-b1.json'),
      loadJson('./config/profiles.json'),
    ]);
    if (!Array.isArray(cardsDocument.cards) || cardsDocument.cards.length !== 60) {
      throw new Error('Talia B1 nie zawiera oczekiwanych 60 kart.');
    }
    const app = new GoetheApp(cardsDocument.cards, profilesDocument.profiles || []);
    globalThis.goethe = app;
    await app.init();
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname))) {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).then((registration) => {
        registration.addEventListener('updatefound', () => {
          const worker = registration.installing;
          worker?.addEventListener('statechange', () => {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) {
              app.toast('Dostępna jest nowa wersja aplikacji. Odśwież stronę po zakończeniu sesji.', 'info');
            }
          });
        });
      }).catch(() => {});
    }
  } catch (error) {
    document.documentElement.classList.add('app-ready');
    const root = document.querySelector('#fatal-error');
    root.hidden = false;
    root.innerHTML = `<h1>Nie udało się uruchomić aplikacji</h1><p>${escapeHtml(error.message)}</p><button type="button" onclick="location.reload()">Spróbuj ponownie</button>`;
    console.error(error);
  }
}

bootstrap();
