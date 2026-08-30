const slides = [
  {
    icon: '↺',
    title: 'Najpierw przypomnij, potem odsłoń',
    body: 'Spróbuj odtworzyć odpowiedź bez podglądania. Sam wysiłek przypominania jest częścią treningu — nawet wtedy, gdy odpowiedź nie jest idealna.',
    label: 'Aktywna pamięć',
    profileId: 'active-recall',
    profileLabel: 'Polecany profil: Aktywna pamięć',
  },
  {
    icon: '◷',
    title: 'Wracaj w odpowiednim momencie',
    body: 'Kartoteka planuje kolejne spotkanie z kartą po 1, 3, 7, 21 i 60 dniach, a następnie dopasowuje odstęp do Twoich ocen.',
    label: 'Powtórki w odstępach',
    profileId: 'standard-sm2',
    profileLabel: 'Polecany profil: Standard SM-2',
  },
  {
    icon: '⇄',
    title: 'Mieszaj podobne umiejętności',
    body: 'Sesja mieszana przeplata rzeczowniki, rekcję i zdania oraz zmienia format. Możesz wybrać mieszanie losowe, umiarkowane albo małe bloki.',
    label: 'Interleaving',
    profileId: 'mixed-b1',
    profileLabel: 'Polecany profil: Mieszana B1',
  },
  {
    icon: '10′',
    title: 'Dopasuj sesję do dnia',
    body: 'Ustaw liczbę nowych kart, czas oraz cel tygodniowy. Krótka sesja jest pełnowartościowa — najważniejsze, by wrócić następnego dnia.',
    label: 'Plan dnia',
    profileId: 'office-silent',
    profileLabel: 'Na szybki dzień: Biuro — cicho',
  },
];

export async function activate(context) {
  const dialog = document.querySelector('#onboarding-dialog');
  const content = dialog.querySelector('#onboarding-slide');
  const dots = dialog.querySelector('#onboarding-dots');
  const back = dialog.querySelector('#onboarding-back');
  const next = dialog.querySelector('#onboarding-next');
  const close = dialog.querySelector('#onboarding-close');
  let index = 0;

  function render() {
    const slide = slides[index];
    content.innerHTML = `<div class="onboarding-icon" aria-hidden="true">${slide.icon}</div><span class="eyebrow">${slide.label}</span><h2>${slide.title}</h2><p>${slide.body}</p><button class="profile-method-link" data-select-tutorial-profile="${slide.profileId}" type="button">${slide.profileLabel}</button>`;
    dots.innerHTML = slides.map((_, i) => `<button type="button" data-slide="${i}" class="${i === index ? 'is-active' : ''}" aria-label="Ekran ${i + 1}" aria-current="${i === index ? 'step' : 'false'}"></button>`).join('');
    back.disabled = index === 0;
    next.textContent = index === slides.length - 1 ? 'Zaczynam' : 'Dalej';
    content.querySelector('[data-select-tutorial-profile]').addEventListener('click', (event) => {
      const profileId = event.currentTarget.dataset.selectTutorialProfile;
      const profile = context.profiles.find((item) => item.id === profileId);
      if (!profile) return;
      context.store.dispatch('goethe://command/profile/select/v1', { profileId });
      context.store.dispatch('goethe://command/settings/change/v1', {
        audioMode: profile.audio,
        targetMinutes: profile.defaultMinutes,
        newCardsPerDay: profile.defaultNewCards,
        hints: profile.hints,
        enabledDecks: profile.decks,
        interleavingStyle: profile.interleavingStyle || 'balanced',
        customProfile: null,
      });
      context.ui.toast(`Wybrano profil „${profile.shortName || profile.name}”.`, 'success');
    });
  }

  function open() {
    index = 0;
    render();
    dialog.showModal();
  }

  function complete() {
    context.store.dispatch('goethe://command/onboarding/complete/v1', { slides: slides.length });
    dialog.close();
  }

  next.addEventListener('click', () => {
    if (index === slides.length - 1) complete();
    else { index += 1; render(); }
  });
  back.addEventListener('click', () => { index = Math.max(0, index - 1); render(); });
  close.addEventListener('click', complete);
  dots.addEventListener('click', (event) => {
    const button = event.target.closest('[data-slide]');
    if (!button) return;
    index = Number(button.dataset.slide);
    render();
  });
  document.querySelectorAll('[data-open-onboarding]').forEach((button) => button.addEventListener('click', open));

  if (!context.store.getState().settings.onboardingSeen) setTimeout(open, 300);
  context.onboarding = { open };
  return context.onboarding;
}
