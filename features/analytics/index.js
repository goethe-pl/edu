import { formatDuration, formatPercent, localDayKey, startOfDay } from '../../assets/js/core/utils.js';

const MODE_LABELS = {
  flashcard: 'Kartoteka',
  quiz: 'Quiz',
  writing: 'Pisanie',
  context: 'Kontekst',
};
const DECK_LABELS = { nouns: 'Rzeczowniki', government: 'Rekcja', sentences: 'Zdania' };

function titleCase(value) {
  const text = String(value || 'inne');
  return text.charAt(0).toLocaleUpperCase('pl') + text.slice(1);
}

function dayOffset(offset) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return localDayKey(d);
}

function calculateStreak(sessions) {
  const days = new Set(sessions.filter((s) => s.cards > 0).map((s) => s.day || localDayKey(s.finishedAt)));
  let streak = 0;
  let offset = 0;
  if (!days.has(dayOffset(0)) && days.has(dayOffset(-1))) offset = -1;
  while (days.has(dayOffset(offset))) {
    streak += 1;
    offset -= 1;
  }
  return streak;
}

function aggregateResults(events, field) {
  const result = new Map();
  const grades = events.filter((event) => event.uri === 'goethe://event/card/graded/v1');
  for (const event of grades) {
    const key = event.payload?.[field] || 'inne';
    const current = result.get(key) || { total: 0, correct: 0, gradeSum: 0 };
    current.total += 1;
    current.correct += Number(event.payload?.grade || 0) >= 3 ? 1 : 0;
    current.gradeSum += Number(event.payload?.grade || 0);
    result.set(key, current);
  }
  return [...result.entries()].map(([key, value]) => ({
    key,
    ...value,
    accuracy: value.total ? value.correct / value.total : 0,
    average: value.total ? value.gradeSum / value.total : 0,
  }));
}

function barRows(items, labels = {}) {
  if (!items.length) return '<p class="empty-state">Brak danych — ukończ pierwszą sesję.</p>';
  return items.sort((a, b) => b.total - a.total).map((item) => `
    <div class="metric-row">
      <div><strong>${labels[item.key] || titleCase(item.key)}</strong><small>${item.total} odpowiedzi</small></div>
      <div class="metric-bar" aria-label="Skuteczność ${Math.round(item.accuracy * 100)} procent">
        <span style="width:${Math.round(item.accuracy * 100)}%"></span>
      </div>
      <b>${formatPercent(item.accuracy)}</b>
    </div>`).join('');
}

function weakestArea(groups) {
  const candidates = groups.flatMap(({ items, labels, type }) => items
    .filter((item) => item.total >= 2)
    .map((item) => ({ ...item, label: labels[item.key] || titleCase(item.key), type })));
  return candidates.sort((a, b) => a.accuracy - b.accuracy || b.total - a.total)[0] || null;
}

function weeklyData(sessions) {
  return Array.from({ length: 7 }, (_, index) => {
    const offset = index - 6;
    const key = dayOffset(offset);
    const cards = sessions.filter((session) => (session.day || localDayKey(session.finishedAt)) === key)
      .reduce((sum, session) => sum + Number(session.cards || 0), 0);
    const date = new Date();
    date.setDate(date.getDate() + offset);
    return {
      key,
      label: new Intl.DateTimeFormat('pl-PL', { weekday: 'short' }).format(date).replace('.', ''),
      cards,
    };
  });
}

function weeklyChart(data) {
  const max = Math.max(1, ...data.map((item) => item.cards));
  return `<div class="week-chart" role="img" aria-label="Liczba odpowiedzi w ostatnich siedmiu dniach">
    ${data.map((item) => `
      <div class="week-column" title="${item.key}: ${item.cards} kart">
        <span class="week-value">${item.cards}</span>
        <div class="week-bar"><i style="height:${Math.max(item.cards ? 8 : 2, Math.round(item.cards / max * 100))}%"></i></div>
        <small>${item.label}</small>
      </div>`).join('')}
  </div>`;
}

function weeklyGoalProgress(sessions, settings) {
  const now = new Date();
  const monday = new Date(now);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  monday.setHours(0, 0, 0, 0);
  const totals = new Map();
  for (const session of sessions) {
    const when = Date.parse(session.finishedAt || 0);
    if (!when || when < monday.getTime()) continue;
    const key = session.day || localDayKey(when);
    totals.set(key, (totals.get(key) || 0) + Number(session.cards || 0));
  }
  const cards = Number(settings.weeklyGoalCards || 10);
  const target = Number(settings.weeklyGoalDays || 5);
  const done = [...totals.values()].filter((value) => value >= cards).length;
  return { done, target, cards };
}

function downloadText(filename, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function csvCell(value) {
  const text = String(value ?? '');
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function metricsFromSummary(summary, group) {
  return Object.entries(summary.performance?.[group] || {}).map(([key, value]) => ({
    key,
    ...value,
    accuracy: value.total ? value.correct / value.total : 0,
  }));
}

export async function activate(context) {
  const statsRoot = document.querySelector('#analytics-content');
  const summaryRoot = document.querySelector('#session-summary-content');

  function nextDueText() {
    const due = Object.values(context.store.getState().progress)
      .map((item) => Number(item.dueAt || 0))
      .filter((timestamp) => timestamp > Date.now())
      .sort((a, b) => a - b)[0];
    if (!due) return 'Brak zaplanowanych powtórek';
    const diff = Math.max(0, Math.round((startOfDay(due) - startOfDay()) / 86_400_000));
    if (diff === 0) return 'Jeszcze dzisiaj';
    if (diff === 1) return 'Jutro';
    return `Za ${diff} dni`;
  }

  function renderStats() {
    const state = context.store.getState();
    const sessions = state.sessions || [];
    const totalCards = sessions.reduce((sum, session) => sum + Number(session.cards || 0), 0);
    const totalCorrect = sessions.reduce((sum, session) => sum + Number(session.correct || 0), 0);
    const totalSeconds = sessions.reduce((sum, session) => sum + Number(session.durationSeconds || 0), 0);
    const mature = Object.values(state.progress).filter((item) => Number(item.intervalDays || 0) >= 7);
    const matureAccuracy = mature.length
      ? mature.reduce((sum, item) => sum + (Number(item.correct || 0) / Math.max(1, Number(item.attempts || 0))), 0) / mature.length
      : 0;
    const byFormat = aggregateResults(state.analytics.events, 'format');
    const byDeck = aggregateResults(state.analytics.events, 'deck');
    const byTopic = aggregateResults(state.analytics.events, 'topic');
    const weak = weakestArea([
      { items: byDeck, labels: DECK_LABELS, type: 'talia' },
      { items: byFormat, labels: MODE_LABELS, type: 'format' },
      { items: byTopic, labels: {}, type: 'temat' },
    ]);
    const goal = weeklyGoalProgress(sessions, state.settings);
    statsRoot.innerHTML = `
      ${weak ? `<section class="insight-card"><span class="insight-icon">!</span><div><h3>Najsłabszy obszar: ${weak.label}</h3><p>${formatPercent(weak.accuracy)} poprawnych w ${weak.total} odpowiedziach (${weak.type}). W kolejnej sesji wybierz ten temat lub talię i preferuj pisanie z pamięci.</p></div></section>` : ''}
      <div class="stats-grid">
        <article class="stat-card"><span>Ciąg dni</span><strong>${calculateStreak(sessions)}</strong><small>dni regularnej nauki</small></article>
        <article class="stat-card"><span>Cel tygodniowy</span><strong>${goal.done}/${goal.target}</strong><small>dni po min. ${goal.cards} kart</small></article>
        <article class="stat-card"><span>Wszystkie odpowiedzi</span><strong>${totalCards}</strong><small>${sessions.length} ukończonych sesji</small></article>
        <article class="stat-card"><span>Skuteczność</span><strong>${formatPercent(totalCards ? totalCorrect / totalCards : 0)}</strong><small>oceny Dobre lub Łatwe</small></article>
        <article class="stat-card"><span>Czas nauki</span><strong>${formatDuration(totalSeconds)}</strong><small>${totalCards ? Math.round(totalSeconds / totalCards) : 0} s/kartę</small></article>
        <article class="stat-card"><span>Retencja kart dojrzałych</span><strong>${formatPercent(matureAccuracy)}</strong><small>${mature.length} kart z interwałem ≥ 7 dni</small></article>
        <article class="stat-card"><span>Następna powtórka</span><strong class="stat-text">${nextDueText()}</strong><small>najbliższy termin w kartotece</small></article>
      </div>
      <section class="analytics-panel">
        <div class="section-heading"><div><span class="eyebrow">Ostatnie 7 dni</span><h3>Regularność</h3></div></div>
        ${weeklyChart(weeklyData(sessions))}
      </section>
      <div class="analytics-columns">
        <section class="analytics-panel"><h3>Wyniki według formatu</h3>${barRows(byFormat, MODE_LABELS)}</section>
        <section class="analytics-panel"><h3>Wyniki według talii</h3>${barRows(byDeck, DECK_LABELS)}</section>
      </div>
      <section class="analytics-panel"><h3>Wyniki według tematu</h3>${barRows(byTopic)}</section>
      <p class="privacy-note">Te statystyki są liczone lokalnie i trafiają do zaszyfrowanego sejfu wyłącznie jako część Twojego stanu. Eksport nie zawiera wpisywanych odpowiedzi ani danych urządzenia.</p>`;
  }

  function renderSummary(summary) {
    const bars = [1, 2, 3, 4].map((grade) => {
      const value = Number(summary.gradeCounts?.[grade] || 0);
      const max = Math.max(1, ...Object.values(summary.gradeCounts || {}).map(Number));
      return `<div class="summary-grade grade-${grade}"><span>${value}</span><i style="height:${Math.max(value ? 12 : 2, value / max * 100)}%"></i><small>${['', 'Znowu', 'Trudne', 'Dobre', 'Łatwe'][grade]}</small></div>`;
    }).join('');
    const weak = weakestArea([
      { items: metricsFromSummary(summary, 'decks'), labels: DECK_LABELS, type: 'talia' },
      { items: metricsFromSummary(summary, 'formats'), labels: MODE_LABELS, type: 'format' },
      { items: metricsFromSummary(summary, 'topics'), labels: {}, type: 'temat' },
    ]);
    summaryRoot.innerHTML = `
      <div class="summary-hero">
        <span class="summary-check">✓</span>
        <div><span class="eyebrow">Sesja ukończona</span><h2>Dobra robota</h2><p>Każde samodzielne przypomnienie wzmacnia dostęp do słownictwa.</p></div>
      </div>
      <div class="stats-grid summary-stats">
        <article class="stat-card"><span>Odpowiedzi</span><strong>${summary.cards}</strong><small>${summary.uniqueCards} różnych kart</small></article>
        <article class="stat-card"><span>Skuteczność</span><strong>${formatPercent(summary.accuracy)}</strong><small>Dobre lub Łatwe</small></article>
        <article class="stat-card"><span>Średnia ocena</span><strong>${Number(summary.averageGrade || 0).toFixed(1)}</strong><small>w skali 1–4</small></article>
        <article class="stat-card"><span>Czas</span><strong>${formatDuration(summary.durationSeconds)}</strong><small>${Math.round(summary.averageSecondsPerCard || 0)} s/kartę</small></article>
      </div>
      <section class="summary-chart"><h3>Rozkład ocen</h3><div class="summary-bars">${bars}</div></section>
      ${weak ? `<div class="summary-insight"><strong>Do powtórzenia: ${weak.label}</strong><span>${formatPercent(weak.accuracy)} poprawnych w tej sesji. Rozważ następną sesję tematyczną lub aktywną pamięć.</span></div>` : ''}
      <div class="summary-actions">
        <button class="button button-primary" id="summary-back-home" type="button">Wróć do planu dnia</button>
        <button class="button button-secondary" id="summary-open-stats" type="button">Zobacz statystyki</button>
      </div>`;
    summaryRoot.querySelector('#summary-back-home').addEventListener('click', () => context.ui.showScreen('dashboard'));
    summaryRoot.querySelector('#summary-open-stats').addEventListener('click', () => {
      renderStats();
      context.ui.showScreen('analytics');
    });
  }

  document.querySelector('#export-analytics-json').addEventListener('click', () => {
    const state = context.store.getState();
    const document = {
      format: 'goethe-analytics',
      version: 1,
      exportedAt: new Date().toISOString(),
      sessions: state.sessions,
      events: state.analytics.events.filter((event) => event.uri === 'goethe://event/card/graded/v1'),
    };
    downloadText(`goethe-analityka-${localDayKey()}.json`, JSON.stringify(document, null, 2), 'application/json');
  });

  document.querySelector('#export-analytics-csv').addEventListener('click', () => {
    const events = context.store.getState().analytics.events.filter((event) => event.uri === 'goethe://event/card/graded/v1');
    const headers = ['at', 'day', 'cardId', 'deck', 'topic', 'format', 'direction', 'grade', 'similarity', 'durationSeconds'];
    const rows = events.map((event) => headers.map((key) => csvCell(key === 'at' || key === 'day' ? event[key] : event.payload?.[key])).join(','));
    downloadText(`goethe-analityka-${localDayKey()}.csv`, `\uFEFF${headers.join(',')}\n${rows.join('\n')}`, 'text/csv;charset=utf-8');
  });

  document.querySelector('#reset-analytics').addEventListener('click', () => {
    if (!confirm('Usunąć lokalną historię sesji i statystyki? Harmonogram kart pozostanie bez zmian.')) return;
    context.store.dispatch('goethe://command/analytics/reset/v1');
    renderStats();
    context.ui.toast('Historia statystyk została usunięta.', 'success');
  });

  context.store.addEventListener('changed', () => {
    if (context.ui.isScreen('analytics')) renderStats();
  });
  context.analytics = { renderStats, renderSummary };
  renderStats();
  return context.analytics;
}
