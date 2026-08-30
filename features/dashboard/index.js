import { dueCounts, estimateSession } from '../../assets/js/core/session-engine.js';
import { escapeHtml, localDayKey } from '../../assets/js/core/utils.js';

function profileCard(profile, selected) {
  return `
    <button class="profile-card ${selected ? 'is-selected' : ''}" type="button" data-profile-id="${escapeHtml(profile.id)}"
      aria-pressed="${selected ? 'true' : 'false'}">
      <span class="profile-icon" aria-hidden="true">${escapeHtml(profile.icon)}</span>
      <span class="profile-copy">
        <strong>${escapeHtml(profile.name)}</strong>
        <small>${escapeHtml(profile.description)}</small>
        <span class="method-note">${escapeHtml(profile.method)}</span>
      </span>
      <span class="profile-check" aria-hidden="true">✓</span>
    </button>`;
}

function calculateStreak(sessions) {
  const days = new Set((sessions || []).filter((item) => Number(item.cards || 0) > 0).map((item) => item.day));
  let result = 0;
  const date = new Date();
  if (!days.has(localDayKey(date))) date.setDate(date.getDate() - 1);
  while (days.has(localDayKey(date))) {
    result += 1;
    date.setDate(date.getDate() - 1);
  }
  return result;
}

function weeklyGoal(sessions, settings) {
  const now = new Date();
  const monday = new Date(now);
  const weekday = (monday.getDay() + 6) % 7;
  monday.setDate(monday.getDate() - weekday);
  monday.setHours(0, 0, 0, 0);
  const totals = new Map();
  for (const session of sessions || []) {
    const finished = Date.parse(session.finishedAt || session.startedAt || 0);
    if (!finished || finished < monday.getTime()) continue;
    const key = session.day || localDayKey(finished);
    totals.set(key, (totals.get(key) || 0) + Number(session.cards || 0));
  }
  const threshold = Number(settings.weeklyGoalCards || 10);
  const completedDays = [...totals.values()].filter((cards) => cards >= threshold).length;
  const targetDays = Number(settings.weeklyGoalDays || 5);
  return { completedDays, targetDays, threshold, ratio: Math.min(1, completedDays / Math.max(1, targetDays)) };
}

export async function activate(context) {
  const container = document.querySelector('#profile-grid');
  const dueValue = document.querySelector('#today-due');
  const newValue = document.querySelector('#today-new');
  const estimateValue = document.querySelector('#today-estimate');
  const averageValue = document.querySelector('#today-average');
  const plannedValue = document.querySelector('#today-planned');
  const newSlider = document.querySelector('#new-cards-range');
  const newOutput = document.querySelector('#new-cards-output');
  const timeButtons = [...document.querySelectorAll('[data-target-minutes]')];
  const startButton = document.querySelector('#start-session');
  const advanced = document.querySelector('#advanced-session-settings');
  const customModeMix = document.querySelector('#custom-mode-mix');
  const goalDaysInput = document.querySelector('#weekly-goal-days');
  const goalCardsInput = document.querySelector('#weekly-goal-cards');

  function selectedProfile() {
    const id = context.store.getState().settings.selectedProfile;
    return context.profiles.find((profile) => profile.id === id) || context.profiles[0];
  }

  function renderProfiles() {
    const selected = selectedProfile().id;
    container.innerHTML = context.profiles.map((profile) => profileCard(profile, profile.id === selected)).join('');
  }

  function renderWeeklyGoal() {
    const state = context.store.getState();
    const goal = weeklyGoal(state.sessions, state.settings);
    document.querySelector('#weekly-goal-title').textContent = `Cel: ${goal.targetDays} dni po min. ${goal.threshold} kart`;
    document.querySelector('#weekly-goal-copy').textContent = `${goal.completedDays} z ${goal.targetDays} dni w tym tygodniu`;
    document.querySelector('#weekly-goal-fill').style.width = `${Math.round(goal.ratio * 100)}%`;
    document.querySelector('#weekly-goal-streak').textContent = `Ciąg: ${calculateStreak(state.sessions)} dni`;
    goalDaysInput.value = String(goal.targetDays);
    goalCardsInput.value = String(goal.threshold);
  }

  function renderPlan() {
    const state = context.store.getState();
    const profile = selectedProfile();
    const selectedCards = context.cards.filter((card) =>
      state.settings.enabledDecks.includes(card.deck)
      && (state.settings.topic === 'all' || state.settings.topic === card.topic));
    const counts = dueCounts(selectedCards, state.progress);
    const estimate = estimateSession(selectedCards, profile, state.settings, state.progress, state.sessions);
    dueValue.textContent = String(counts.due);
    newValue.textContent = String(Math.min(counts.fresh, state.settings.newCardsPerDay));
    estimateValue.textContent = estimate.planned
      ? `${estimate.estimatedMinutesMin}–${estimate.estimatedMinutesMax} min`
      : '—';
    averageValue.textContent = estimate.planned ? `ok. ${Math.round(estimate.averageSecondsPerCard)} s/kartę` : '';
    plannedValue.textContent = String(estimate.planned);
    newSlider.value = String(state.settings.newCardsPerDay);
    newOutput.value = String(state.settings.newCardsPerDay);
    newOutput.textContent = String(state.settings.newCardsPerDay);
    timeButtons.forEach((button) => {
      const active = Number(button.dataset.targetMinutes) === Number(state.settings.targetMinutes);
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    startButton.disabled = selectedCards.length === 0;
    startButton.querySelector('span').textContent = estimate.planned
      ? `Rozpocznij sesję · ${estimate.planned} kart`
      : 'Rozpocznij trening dodatkowy';
    renderWeeklyGoal();
  }

  function renderAdvanced() {
    const state = context.store.getState();
    const profile = selectedProfile();
    const custom = state.settings.customProfile;
    document.querySelector('#deck-nouns').checked = state.settings.enabledDecks.includes('nouns');
    document.querySelector('#deck-government').checked = state.settings.enabledDecks.includes('government');
    document.querySelector('#deck-sentences').checked = state.settings.enabledDecks.includes('sentences');
    document.querySelector('#hint-level').value = state.settings.hints || profile.hints;
    customModeMix.hidden = !custom;
    document.querySelector('#custom-profile-toggle').checked = Boolean(custom);
    if (custom) {
      for (const mode of ['flashcard', 'quiz', 'writing', 'context']) {
        const input = document.querySelector(`#mix-${mode}`);
        if (input) input.value = Math.round(Number(custom.modeMix?.[mode] || 0) * 100);
      }
      document.querySelector('#ordering-select').value = custom.ordering || profile.ordering;
      document.querySelector('#interleaving-style-select').value = custom.interleavingStyle || profile.interleavingStyle || 'balanced';
    }
  }

  function render() {
    renderProfiles();
    renderPlan();
    renderAdvanced();
  }

  container.addEventListener('click', (event) => {
    const button = event.target.closest('[data-profile-id]');
    if (!button) return;
    const profile = context.profiles.find((item) => item.id === button.dataset.profileId);
    context.store.dispatch('goethe://command/profile/select/v1', { profileId: profile.id });
    context.store.dispatch('goethe://command/settings/change/v1', {
      audioMode: profile.audio,
      targetMinutes: profile.defaultMinutes,
      newCardsPerDay: profile.defaultNewCards,
      hints: profile.hints,
      enabledDecks: profile.decks,
      interleavingStyle: profile.interleavingStyle || 'balanced',
      customProfile: null,
    });
    render();
  });

  newSlider.addEventListener('input', () => {
    const value = Number(newSlider.value);
    newOutput.value = String(value);
    newOutput.textContent = String(value);
    context.store.dispatch('goethe://command/settings/change/v1', { newCardsPerDay: value });
    renderPlan();
  });

  timeButtons.forEach((button) => button.addEventListener('click', () => {
    context.store.dispatch('goethe://command/settings/change/v1', {
      targetMinutes: Number(button.dataset.targetMinutes),
    });
    renderPlan();
  }));

  function saveWeeklyGoal() {
    context.store.dispatch('goethe://command/settings/change/v1', {
      weeklyGoalDays: Math.max(1, Math.min(7, Number(goalDaysInput.value || 5))),
      weeklyGoalCards: Math.max(1, Math.min(100, Number(goalCardsInput.value || 10))),
    });
    renderWeeklyGoal();
  }
  goalDaysInput.addEventListener('change', saveWeeklyGoal);
  goalCardsInput.addEventListener('change', saveWeeklyGoal);

  advanced.addEventListener('change', (event) => {
    if (event.target.matches('[data-deck]')) {
      const enabledDecks = [...advanced.querySelectorAll('[data-deck]:checked')].map((input) => input.dataset.deck);
      if (!enabledDecks.length) {
        event.target.checked = true;
        context.ui.toast('Co najmniej jedna talia musi pozostać aktywna.', 'warning');
        return;
      }
      context.store.dispatch('goethe://command/settings/change/v1', { enabledDecks });
    }
    if (event.target.id === 'hint-level') {
      context.store.dispatch('goethe://command/settings/change/v1', { hints: event.target.value });
    }
    if (event.target.id === 'custom-profile-toggle') {
      const profile = selectedProfile();
      context.store.dispatch('goethe://command/settings/change/v1', {
        customProfile: event.target.checked ? {
          modeMix: { ...profile.modeMix },
          ordering: profile.ordering,
          interleavingStyle: profile.interleavingStyle || 'balanced',
        } : null,
      });
    }
    if (event.target.matches('[data-mode-weight], #ordering-select, #interleaving-style-select')) {
      const modeValues = {};
      let total = 0;
      for (const mode of ['flashcard', 'quiz', 'writing', 'context']) {
        const value = Number(document.querySelector(`#mix-${mode}`).value || 0);
        modeValues[mode] = value;
        total += value;
      }
      if (total <= 0) total = 1;
      for (const mode of Object.keys(modeValues)) modeValues[mode] /= total;
      context.store.dispatch('goethe://command/settings/change/v1', {
        customProfile: {
          modeMix: modeValues,
          ordering: document.querySelector('#ordering-select').value,
          interleavingStyle: document.querySelector('#interleaving-style-select').value,
        },
      });
    }
    render();
  });

  startButton.addEventListener('click', () => context.startSession());
  document.querySelector('#resume-session').addEventListener('click', () => context.resumeSession());

  context.store.addEventListener('changed', (event) => {
    if (event.detail.commandUri.includes('settings') || event.detail.commandUri.includes('profile') || event.detail.commandUri.includes('session/finish')) render();
  });

  render();
  return { render, weeklyGoal };
}
