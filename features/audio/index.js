export async function activate(context) {
  const supported = 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
  let voices = [];

  const modeSelects = [...document.querySelectorAll('[data-audio-mode-select]')];
  const voiceSelect = document.querySelector('#tts-voice-select');
  const rateRange = document.querySelector('#tts-rate-range');
  const rateOutput = document.querySelector('#tts-rate-output');
  const testButton = document.querySelector('#tts-test');
  const status = document.querySelector('#tts-support-status');

  function germanVoices() {
    return voices.filter((voice) => /^de(?:-|$)/i.test(voice.lang));
  }

  function preferredVoice(explicitUri = '') {
    const candidates = germanVoices();
    return voices.find((voice) => voice.voiceURI === explicitUri)
      || candidates.find((voice) => /^de-DE$/i.test(voice.lang))
      || candidates[0]
      || null;
  }

  function refreshVoices() {
    voices = supported ? speechSynthesis.getVoices() : [];
    render();
  }

  function speak(text, { manual = false, mode = null, voiceURI = null, rate = null } = {}) {
    const settings = context.store.getState().settings;
    const effectiveMode = mode ?? settings.audioMode;
    if (!supported) {
      if (manual) context.ui.toast('Ta przeglądarka nie udostępnia syntezy mowy.', 'warning');
      return false;
    }
    if (effectiveMode === 'off') {
      if (manual) context.ui.toast('Audio jest wyłączone dla tej sesji.', 'info');
      return false;
    }
    const clean = String(text || '').trim();
    if (!clean) return false;
    speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(clean);
    utterance.lang = 'de-DE';
    utterance.rate = Math.min(1.4, Math.max(0.6, Number(rate ?? settings.ttsRate ?? 0.9)));
    utterance.pitch = 1;
    const voice = preferredVoice(voiceURI ?? settings.ttsVoiceURI ?? '');
    if (voice) utterance.voice = voice;
    speechSynthesis.speak(utterance);
    context.store.dispatch('goethe://command/audio/play/v1', {
      source: manual ? 'manual' : 'automatic',
      length: clean.length,
      voice: voice?.voiceURI || null,
      rate: utterance.rate,
    });
    return true;
  }

  function stop() {
    if (supported) speechSynthesis.cancel();
  }

  function render() {
    const settings = context.store.getState().settings;
    modeSelects.forEach((select) => {
      select.value = settings.audioMode;
      select.disabled = !supported;
      select.title = supported ? '' : 'Synteza mowy jest niedostępna';
    });
    document.documentElement.dataset.audio = settings.audioMode;

    if (voiceSelect) {
      const current = settings.ttsVoiceURI || '';
      const options = germanVoices();
      voiceSelect.innerHTML = `<option value="">Automatyczny głos niemiecki</option>${options.map((voice) => (
        `<option value="${voice.voiceURI.replaceAll('&', '&amp;').replaceAll('"', '&quot;')}">${voice.name} · ${voice.lang}${voice.localService ? ' · lokalny' : ''}</option>`
      )).join('')}`;
      voiceSelect.value = options.some((voice) => voice.voiceURI === current) ? current : '';
      voiceSelect.disabled = !supported || options.length === 0;
    }
    if (rateRange) rateRange.value = String(settings.ttsRate || 0.9);
    if (rateOutput) rateOutput.textContent = `${Number(settings.ttsRate || 0.9).toLocaleString('pl-PL', { maximumFractionDigits: 2 })}×`;
    if (testButton) testButton.disabled = !supported || settings.audioMode === 'off';
    if (status) {
      const count = germanVoices().length;
      status.textContent = supported
        ? `TTS dostępny. Wykryte niemieckie głosy: ${count}. Dostępność i brzmienie zależą od systemu.`
        : 'TTS nie jest dostępny; aplikacja pozostaje w pełni użyteczna bez audio.';
    }
  }

  modeSelects.forEach((select) => select.addEventListener('change', () => {
    context.store.dispatch('goethe://command/settings/change/v1', { audioMode: select.value });
    if (select.value === 'off') stop();
    render();
  }));
  voiceSelect?.addEventListener('change', () => {
    context.store.dispatch('goethe://command/settings/change/v1', { ttsVoiceURI: voiceSelect.value });
    render();
  });
  rateRange?.addEventListener('input', () => {
    context.store.dispatch('goethe://command/settings/change/v1', { ttsRate: Number(rateRange.value) });
    render();
  });
  testButton?.addEventListener('click', () => speak('Guten Tag. Heute üben wir Deutsch.', { manual: true }));

  context.store.addEventListener('changed', (event) => {
    if (event.detail.commandUri.includes('settings')) render();
  });
  addEventListener('pagehide', stop);
  if (supported) speechSynthesis.addEventListener?.('voiceschanged', refreshVoices);
  refreshVoices();
  context.audio = { supported, speak, stop, refreshVoices, germanVoices };
  return context.audio;
}
