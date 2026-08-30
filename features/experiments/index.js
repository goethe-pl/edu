import { deterministicVariant } from '../../assets/js/core/session-engine.js';
import { nowIso } from '../../assets/js/core/utils.js';

export async function activate(context) {
  const toggle = document.querySelector('#experiment-opt-in');
  const details = document.querySelector('#experiment-details');
  const experimentId = 'ordering-block-vs-interleaved-2026-01';

  function ensureAssignment() {
    const state = context.store.getState();
    if (!state.analytics.experiment.optedIn) return;
    if (state.analytics.experiment.id === experimentId && state.analytics.experiment.variant) return;
    const variant = deterministicVariant(state.meta.clientId, experimentId);
    context.store.dispatch('goethe://command/experiment/opt/v1', {
      optedIn: true,
      id: experimentId,
      variant,
      assignedAt: nowIso(),
    });
  }

  function render() {
    const experiment = context.store.getState().analytics.experiment;
    toggle.checked = Boolean(experiment.optedIn);
    details.hidden = !experiment.optedIn;
    if (experiment.optedIn) {
      details.innerHTML = `<strong>Aktywny test kolejności: wariant ${experiment.variant}</strong><p>${experiment.variant === 'A' ? 'Domyślna kolejność blokowa' : 'Domyślne przeplatanie talii'}. Nadal możesz ręcznie wybrać dowolny preset.</p>`;
    }
  }

  toggle.addEventListener('change', () => {
    if (toggle.checked) {
      const variant = deterministicVariant(context.store.getState().meta.clientId, experimentId);
      context.store.dispatch('goethe://command/experiment/opt/v1', {
        optedIn: true,
        id: experimentId,
        variant,
        assignedAt: nowIso(),
      });
      context.ui.toast('Dołączono do lokalnego eksperymentu. Wyniki nie są wysyłane zbiorczo.', 'success');
    } else {
      context.store.dispatch('goethe://command/experiment/opt/v1', {
        optedIn: false,
        id: null,
        variant: null,
        assignedAt: null,
      });
    }
    render();
  });

  ensureAssignment();
  render();
  context.experiments = {
    profileOverride(profile) {
      const experiment = context.store.getState().analytics.experiment;
      if (!experiment.optedIn || profile.id !== 'standard-sm2') return profile;
      return { ...profile, ordering: experiment.variant === 'A' ? 'due-first' : 'interleaved' };
    },
  };
  return context.experiments;
}
