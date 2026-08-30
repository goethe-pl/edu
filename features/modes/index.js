import {
  bestSimilarity,
  dueLabel,
  escapeHtml,
  formatPercent,
  seededRandom,
  shuffle,
} from '../../assets/js/core/utils.js';
import {
  previewSchedules,
  reinsertAgain,
  scheduleForGrade,
  sessionSummary,
} from '../../assets/js/core/session-engine.js';

const MODE_LABELS = {
  flashcard: 'Kartoteka SM-2',
  quiz: 'Quiz · 4 odpowiedzi',
  writing: 'Aktywna pamięć',
  context: 'Przegląd w kontekście',
};

const DECK_LABELS = {
  nouns: 'Rzeczowniki',
  government: 'Rekcja',
  sentences: 'Zdania',
};

function presentation(card, item) {
  if (item.direction === 'DE-PL') {
    return {
      promptLabel: 'Przetłumacz na polski',
      prompt: card.de,
      expected: card.pl,
      answer: card.pl,
      secondary: card.de,
      audioText: card.audio || card.de,
    };
  }
  if (item.direction === 'DE-CLOZE') {
    return {
      promptLabel: 'Uzupełnij przyimek i formę',
      prompt: card.promptDe || card.de,
      expected: card.answer,
      answer: card.de,
      secondary: card.answer,
      audioText: card.audio || card.de,
    };
  }
  return {
    promptLabel: 'Przetłumacz na niemiecki',
    prompt: card.pl,
    expected: card.de,
    answer: card.de,
    secondary: card.type === 'cloze' ? card.answer : card.contextDe,
    audioText: card.audio || card.de,
  };
}

function quizOptions(context, card, item, view) {
  const random = seededRandom(`${context.session.id}:${item.itemId}`);
  const candidates = context.cards
    .filter((candidate) => candidate.id !== card.id && candidate.deck === card.deck)
    .map((candidate) => item.direction === 'DE-PL' ? candidate.pl : candidate.de)
    .filter(Boolean);
  return shuffle([...shuffle(candidates, random).slice(0, 3), view.expected], random);
}

function renderComparison(answer, expected, score) {
  if (!answer) return '<p class="comparison-note">Nie wpisano odpowiedzi — porównaj ją w pamięci.</p>';
  const className = score >= 0.88 ? 'good' : score >= 0.62 ? 'close' : 'miss';
  const label = score >= 0.88 ? 'Bardzo blisko' : score >= 0.62 ? 'Częściowa zgodność' : 'Sprawdź różnice';
  return `
    <div class="comparison ${className}">
      <span>${label}</span>
      <strong>${formatPercent(score)}</strong>
      <p>Twoja odpowiedź: <em>${escapeHtml(answer)}</em></p>
      <p>Wzorzec: <em>${escapeHtml(expected)}</em></p>
    </div>`;
}

export async function activate(context) {
  const root = document.querySelector('#learning-card');
  const progress = document.querySelector('#session-progress-fill');
  const counter = document.querySelector('#session-counter');
  const modeBadge = document.querySelector('#session-mode-badge');
  const deckBadge = document.querySelector('#session-deck-badge');
  const exitButton = document.querySelector('#exit-session');

  function current() {
    const session = context.session;
    if (!session) return null;
    const item = session.queue[session.currentIndex];
    const card = context.cards.find((candidate) => candidate.id === item?.cardId);
    return item && card ? { session, item, card, view: presentation(card, item) } : null;
  }

  function answerInputMarkup(item, card, view) {
    if (item.format === 'quiz') {
      const options = quizOptions(context, card, item, view);
      return `
        <fieldset class="quiz-options" aria-label="Wybierz odpowiedź">
          ${options.map((option, index) => `
            <label class="quiz-option">
              <input type="radio" name="quiz-answer" value="${escapeHtml(option)}">
              <span><b>${String.fromCharCode(65 + index)}</b>${escapeHtml(option)}</span>
            </label>`).join('')}
        </fieldset>`;
    }
    if (item.format === 'context') {
      return `
        <div class="context-panel">
          <span>Kontekst</span>
          <p lang="de">${escapeHtml(card.contextDe || card.de)}</p>
          <small>${escapeHtml(card.contextPl || '')}</small>
        </div>
        <textarea id="learner-answer" rows="2" autocomplete="off" spellcheck="false"
          placeholder="Opcjonalnie zapisz odpowiedź…">${escapeHtml(context.session.userAnswer || '')}</textarea>`;
    }
    const placeholder = item.format === 'writing'
      ? 'Wpisz pełną odpowiedź z pamięci…'
      : 'Możesz wpisać odpowiedź albo powiedzieć ją w myślach…';
    return `<textarea id="learner-answer" rows="3" autocomplete="off" autocapitalize="sentences"
      spellcheck="false" placeholder="${placeholder}">${escapeHtml(context.session.userAnswer || '')}</textarea>`;
  }

  function renderQuestion(data) {
    const { session, item, card, view } = data;
    root.innerHTML = `
      <div class="card-question">
        <p class="instruction">${escapeHtml(view.promptLabel)}</p>
        <h2 lang="${item.direction === 'DE-PL' || item.direction === 'DE-CLOZE' ? 'de' : 'pl'}">${escapeHtml(view.prompt)}</h2>
        ${context.store.getState().settings.hints === 'high' ? `<p class="soft-hint">Temat: ${escapeHtml(card.topic)} · ${escapeHtml(DECK_LABELS[card.deck])}</p>` : ''}
      </div>
      <div class="answer-workspace">
        ${answerInputMarkup(item, card, view)}
        <div class="card-actions primary-actions">
          <button class="button button-primary button-large" id="reveal-answer" type="button">
            <span>Odsłoń odpowiedź</span><kbd>Spacja</kbd>
          </button>
        </div>
      </div>`;

    const textarea = root.querySelector('#learner-answer');
    textarea?.focus({ preventScroll: true });
    textarea?.addEventListener('input', () => {
      session.userAnswer = textarea.value;
      context.persistSession();
    });
    root.querySelectorAll('input[name="quiz-answer"]').forEach((input) => input.addEventListener('change', () => {
      session.userAnswer = input.value;
      context.persistSession();
      root.querySelectorAll('.quiz-option').forEach((label) => label.classList.toggle('is-selected', label.contains(input)));
    }));
    root.querySelector('#reveal-answer').addEventListener('click', reveal);
  }

  function renderAnswer(data) {
    const { session, item, card, view } = data;
    const score = bestSimilarity(session.userAnswer, { ...card, de: view.expected, answer: view.expected });
    const previous = context.store.getState().progress[card.id] || {};
    const schedules = previewSchedules(previous);
    root.innerHTML = `
      <div class="card-question compact">
        <p class="instruction">${escapeHtml(view.promptLabel)}</p>
        <h2>${escapeHtml(view.prompt)}</h2>
      </div>
      <div class="revealed-answer" aria-live="polite">
        <span class="answer-label">Poprawna odpowiedź</span>
        <h3 lang="${item.direction === 'DE-PL' ? 'pl' : 'de'}">${escapeHtml(view.answer)}</h3>
        ${view.secondary && view.secondary !== view.answer ? `<p>${escapeHtml(view.secondary)}</p>` : ''}
        ${renderComparison(session.userAnswer, view.expected, score)}
        <div class="answer-audio-row">
          ${session.settings?.audioMode !== 'off' ? '<button class="button button-ghost" id="speak-answer" type="button">🔊 Odtwórz wymowę</button>' : ''}
          <span class="self-check">Oceń jakość przypomnienia, nie tylko pisownię.</span>
        </div>
      </div>
      <div class="grade-grid" role="group" aria-label="Ocena odpowiedzi">
        ${[
          [1, 'Znowu', 'Powtórz w sesji'],
          [2, 'Trudne', dueLabel(schedules[1].dueAt)],
          [3, 'Dobre', dueLabel(schedules[2].dueAt)],
          [4, 'Łatwe', dueLabel(schedules[3].dueAt)],
        ].map(([grade, label, next]) => `
          <button class="grade-button grade-${grade}" data-grade="${grade}" type="button">
            <kbd>${grade}</kbd><strong>${label}</strong><small>${next}</small>
          </button>`).join('')}
      </div>`;

    root.querySelector('#speak-answer')?.addEventListener('click', () => context.audio?.speak(view.audioText, {
      manual: true,
      mode: session.settings?.audioMode,
      voiceURI: session.settings?.ttsVoiceURI,
      rate: session.settings?.ttsRate,
    }));
    root.querySelectorAll('[data-grade]').forEach((button) => button.addEventListener('click', () => grade(Number(button.dataset.grade))));

    const audioMode = session.settings?.audioMode || 'off';
    if (context.audio && audioMode !== 'off') {
      const shouldAutoPlay = audioMode === 'full' || (audioMode === 'pronunciation' && card.deck === 'sentences');
      if (shouldAutoPlay) context.audio.speak(view.audioText, {
        manual: false,
        mode: audioMode,
        voiceURI: session.settings?.ttsVoiceURI,
        rate: session.settings?.ttsRate,
      });
    }
  }

  function render() {
    const data = current();
    if (!data) {
      finish();
      return;
    }
    const { session, item, card } = data;
    const completed = session.currentIndex;
    const total = session.queue.length;
    progress.style.width = `${Math.min(100, total ? (completed / total) * 100 : 0)}%`;
    counter.textContent = `${Math.min(completed + 1, total)} / ${total}`;
    modeBadge.textContent = MODE_LABELS[item.format] || item.format;
    deckBadge.textContent = `${DECK_LABELS[card.deck]} · ${card.topic}`;
    session.revealed ? renderAnswer(data) : renderQuestion(data);
  }

  function reveal() {
    const data = current();
    if (!data || data.session.revealed) return;
    const checked = root.querySelector('input[name="quiz-answer"]:checked');
    const textarea = root.querySelector('#learner-answer');
    data.session.userAnswer = checked?.value ?? textarea?.value ?? data.session.userAnswer ?? '';
    data.session.revealed = true;
    context.store.dispatch('goethe://command/card/reveal/v1', {
      sessionId: data.session.id,
      cardId: data.card.id,
      format: data.item.format,
      answered: Boolean(data.session.userAnswer.trim()),
    });
    context.persistSession();
    render();
  }

  function grade(value) {
    const data = current();
    if (!data || !data.session.revealed) return;
    const now = Date.now();
    const previous = context.store.getState().progress[data.card.id] || {};
    const nextProgress = scheduleForGrade(previous, value, now);
    const score = bestSimilarity(data.session.userAnswer, { ...data.card, de: data.view.expected, answer: data.view.expected });
    const result = {
      cardId: data.card.id,
      deck: data.card.deck,
      topic: data.card.topic,
      format: data.item.format,
      direction: data.item.direction,
      grade: value,
      similarity: score,
      hadAnswer: Boolean(data.session.userAnswer.trim()),
      durationSeconds: Math.max(1, Math.round((now - (data.session.cardStartedAt || now)) / 1000)),
      at: new Date(now).toISOString(),
    };
    data.session.results.push(result);
    context.store.dispatch('goethe://command/card/grade/v1', {
      sessionId: data.session.id,
      cardId: data.card.id,
      grade: value,
      format: data.item.format,
      deck: data.card.deck,
      similarity: score,
      topic: data.card.topic,
      direction: data.item.direction,
      hadAnswer: Boolean(data.session.userAnswer.trim()),
      durationSeconds: result.durationSeconds,
      progress: nextProgress,
    });
    if (value === 1 && Number(data.item.attemptsInSession || 0) < 2) reinsertAgain(data.session, data.item);
    data.session.currentIndex += 1;
    data.session.revealed = false;
    data.session.userAnswer = '';
    data.session.cardStartedAt = Date.now();
    context.persistSession();
    if (data.session.currentIndex >= data.session.queue.length) finish();
    else render();
  }

  function finish() {
    if (!context.session) return;
    const summary = sessionSummary(context.session);
    context.store.dispatch('goethe://command/session/finish/v1', { summary });
    context.session = null;
    context.ui.showScreen('summary');
    context.analytics?.renderSummary(summary);
  }

  function start() {
    if (!context.session) return;
    context.session.cardStartedAt = context.session.cardStartedAt || Date.now();
    context.ui.showScreen('learn');
    render();
  }

  exitButton.addEventListener('click', () => {
    if (!context.session) return;
    const confirmed = confirm('Zakończyć bieżącą sesję? Wyniki już ocenionych kart pozostaną zapisane.');
    if (!confirmed) return;
    if (context.session.results.length) finish();
    else {
      context.store.dispatch('goethe://command/session/abandon/v1', { sessionId: context.session.id });
      context.session = null;
      context.ui.showScreen('dashboard');
    }
  });

  document.addEventListener('keydown', (event) => {
    if (!context.ui.isScreen('learn') || !context.session) return;
    const target = event.target;
    const typing = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
    if (event.code === 'Space' && !context.session.revealed && !typing) {
      event.preventDefault();
      reveal();
    }
    if (event.code === 'Space' && !context.session.revealed && typing && !target.value.trim()) {
      event.preventDefault();
      reveal();
    }
    if (context.session.revealed && ['1', '2', '3', '4'].includes(event.key)) {
      event.preventDefault();
      grade(Number(event.key));
    }
  });

  context.modes = { start, render, reveal, grade, finish };
  return context.modes;
}
