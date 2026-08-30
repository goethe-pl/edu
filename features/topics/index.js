import { unique } from '../../assets/js/core/utils.js';

export async function activate(context) {
  const selects = [...document.querySelectorAll('[data-topic-select]')];
  const topics = unique(context.cards.map((card) => card.topic)).sort((a, b) => a.localeCompare(b, 'pl'));
  const counts = context.cards.reduce((result, card) => {
    result[card.topic] = (result[card.topic] || 0) + 1;
    return result;
  }, {});

  function render() {
    const current = context.store.getState().settings.topic;
    for (const select of selects) {
      select.innerHTML = `<option value="all">Wszystkie tematy (${context.cards.length})</option>${topics.map((topic) => {
        const label = topic.charAt(0).toLocaleUpperCase('pl') + topic.slice(1);
        return `<option value="${topic}">${label} (${counts[topic]})</option>`;
      }).join('')}`;
      select.value = topics.includes(current) ? current : 'all';
    }
  }

  selects.forEach((select) => select.addEventListener('change', () => {
    context.store.dispatch('goethe://command/settings/change/v1', { topic: select.value });
    render();
  }));
  context.store.addEventListener('changed', (event) => {
    if (event.detail.commandUri.includes('settings')) render();
  });
  render();
  return { topics, counts, render, cardsFor: (topic) => context.cards.filter((card) => card.tags?.includes(topic) || card.topic === topic) };
}
