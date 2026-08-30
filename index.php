<?php
declare(strict_types=1);

$nonce = rtrim(strtr(base64_encode(random_bytes(18)), '+/', '-_'), '=');
$isHttps = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
header('Content-Type: text/html; charset=UTF-8');
header('Referrer-Policy: strict-origin-when-cross-origin');
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header('Permissions-Policy: geolocation=(self), microphone=(), camera=(), payment=(), usb=(), interest-cohort=()');
header("Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; manifest-src 'self'; worker-src 'self';");
if ($isHttps) {
    header('Strict-Transport-Security: max-age=31536000; includeSubDomains');
}
?>
<!doctype html>
<html lang="pl" data-theme="light">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="theme-color" content="#f5f2e9">
  <meta name="description" content="Goethe — bezpłatny trenażer języka niemieckiego B1: aktywna pamięć, SM-2, quiz, pisanie, kontekst, TTS i prywatny zapis postępu.">
  <meta name="application-name" content="Goethe B1">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-title" content="Goethe B1">
  <title>goethe · trener niemieckiego B1</title>
  <link rel="manifest" href="./manifest.webmanifest">
  <link rel="icon" href="./icons/icon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="./assets/css/app.css?v=4.1.0">
  <script type="module" src="./assets/js/app.js?v=4.1.0"></script>
</head>
<body>
  <a id="skip-to-content" class="skip-link" href="#main-content">Przejdź do treści</a>
  <input id="passkey-autofill" class="visually-hidden" autocomplete="username webauthn" aria-hidden="true" tabindex="-1">

  <header class="site-header">
    <div class="header-inner">
      <button class="brand" type="button" data-screen-link="dashboard" aria-label="Goethe — strona główna">
        <span class="brand-mark">g.</span>
        <span class="brand-name">goethe</span>
        <small>B1</small>
      </button>
      <nav class="desktop-nav" aria-label="Główna nawigacja">
        <button type="button" data-screen-link="dashboard" class="is-active">Plan dnia</button>
        <button type="button" data-screen-link="analytics">Statystyki</button>
        <button type="button" data-screen-link="settings">Ustawienia</button>
        <button type="button" data-screen-link="recovery">Odzyskiwanie</button>
      </nav>
      <div class="header-tools">
        <span class="streak-chip" title="Bieżący ciąg dni"><span aria-hidden="true">◇</span><b id="header-streak">0</b></span>
        <span id="header-sync-state" class="sync-state" data-state="local-only" aria-label="Stan zapisu"></span>
        <div class="theme-mini" role="group" aria-label="Motyw">
          <button type="button" data-theme-choice="light" aria-label="Jasny motyw">☼</button>
          <button type="button" data-theme-choice="system" aria-label="Motyw systemowy">◐</button>
          <button type="button" data-theme-choice="dark" aria-label="Ciemny motyw">☾</button>
        </div>
      </div>
    </div>
  </header>

  <main id="main-content" tabindex="-1">
    <section class="screen dashboard-screen" data-screen="dashboard">
      <div class="page-shell">
        <div class="dashboard-hero">
          <div>
            <span class="eyebrow">Twój plan dnia</span>
            <h1 tabindex="-1">Jak chcesz dziś ćwiczyć?</h1>
            <p>Wybierz profil sesji. Harmonogram każdej karty pozostaje wspólny, niezależnie od formatu ćwiczenia.</p>
          </div>
          <button id="resume-session" class="button button-secondary" type="button" hidden>Wznów niedokończoną sesję</button>
        </div>

        <div class="today-strip" aria-label="Dzisiejszy plan">
          <div><span>Do powtórki</span><strong id="today-due">0</strong></div>
          <div><span>Nowe dzisiaj</span><strong id="today-new">0</strong></div>
          <div><span>Planowane</span><strong id="today-planned">0</strong></div>
          <div><span>Szacowany czas</span><strong id="today-estimate">—</strong><small id="today-average"></small></div>
        </div>
        <section class="weekly-goal-card" aria-label="Cel tygodniowy">
          <div><span class="eyebrow">Regularność</span><strong id="weekly-goal-title">Cel: 5 dni nauki</strong><small id="weekly-goal-copy">0 z 5 dni w tym tygodniu</small></div>
          <div class="weekly-goal-meter" aria-hidden="true"><span id="weekly-goal-fill"></span></div>
          <b id="weekly-goal-streak">Ciąg: 0 dni</b>
        </section>

        <section class="dashboard-section" aria-labelledby="profiles-heading">
          <div class="section-heading">
            <div><span class="eyebrow">Profil sesji</span><h2 id="profiles-heading">Wybierz sposób pracy</h2></div>
            <button data-open-onboarding class="text-button" type="button">Jak działają metody?</button>
          </div>
          <div id="profile-grid" class="profile-grid"></div>
        </section>

        <section class="day-plan-card" aria-labelledby="plan-settings-heading">
          <div class="section-heading compact">
            <div><span class="eyebrow">Intensywność</span><h2 id="plan-settings-heading">Dopasuj dzisiejszą sesję</h2></div>
          </div>
          <div class="plan-controls">
            <label class="range-control">
              <span><strong>Ile nowych kart?</strong><small>Powtórki zawsze mają pierwszeństwo.</small></span>
              <div><input id="new-cards-range" type="range" min="0" max="20" step="1" value="10"><output id="new-cards-output">10</output></div>
            </label>
            <fieldset class="time-control">
              <legend>Docelowy czas</legend>
              <div class="segmented-control">
                <button type="button" data-target-minutes="5">5 min</button>
                <button type="button" data-target-minutes="10">10 min</button>
                <button type="button" data-target-minutes="15">15 min</button>
                <button type="button" data-target-minutes="20">20 min</button>
              </div>
            </fieldset>
            <label class="select-control">
              <span>Temat</span>
              <select data-topic-select><option value="all">Wszystkie tematy</option></select>
            </label>
          </div>

          <details id="advanced-session-settings" class="advanced-settings">
            <summary>Ustawienia własnego trybu <small>dla zaawansowanych</small></summary>
            <div class="advanced-grid">
              <fieldset><legend>Talie</legend>
                <label><input id="deck-nouns" type="checkbox" data-deck="nouns"> Rzeczowniki</label>
                <label><input id="deck-government" type="checkbox" data-deck="government"> Rekcja</label>
                <label><input id="deck-sentences" type="checkbox" data-deck="sentences"> Zdania PL ↔ DE</label>
              </fieldset>
              <label class="select-control"><span>Poziom podpowiedzi</span><select id="hint-level"><option value="minimal">Minimalny</option><option value="normal">Standardowy</option><option value="high">Rozszerzony</option></select></label>
              <label class="switch-row"><input id="custom-profile-toggle" type="checkbox" role="switch"><span><strong>Własny miks formatów</strong><small>Nadpisuje udziały z wybranego presetu.</small></span></label>
            </div>
            <div id="custom-mode-mix" class="custom-mix" hidden>
              <label>Kartoteka <input id="mix-flashcard" data-mode-weight type="number" min="0" max="100" value="25">%</label>
              <label>Quiz <input id="mix-quiz" data-mode-weight type="number" min="0" max="100" value="25">%</label>
              <label>Pisanie <input id="mix-writing" data-mode-weight type="number" min="0" max="100" value="25">%</label>
              <label>Kontekst <input id="mix-context" data-mode-weight type="number" min="0" max="100" value="25">%</label>
              <label>Kolejność <select id="ordering-select"><option value="interleaved">Mieszana</option><option value="due-first">Najpierw zaległe</option><option value="topic-block">Blokami tematycznymi</option></select></label>
              <label>Styl mieszania <select id="interleaving-style-select"><option value="balanced">Umiarkowane (ABCA)</option><option value="random">Losowe</option><option value="blocks">Małe bloki (AABB)</option></select></label>
            </div>
          </details>
          <button id="start-session" class="button button-primary start-button" type="button"><span>Rozpocznij sesję</span><b aria-hidden="true">→</b></button>
        </section>
      </div>
    </section>

    <section class="screen learning-screen" data-screen="learn" hidden>
      <div class="learning-shell">
        <div class="session-topbar">
          <button id="exit-session" class="icon-button" type="button" aria-label="Zakończ sesję">×</button>
          <div class="session-progress"><span id="session-progress-fill"></span></div>
          <strong id="session-counter">1 / 1</strong>
        </div>
        <div class="session-badges"><span id="session-mode-badge"></span><span id="session-deck-badge"></span></div>
        <article id="learning-card" class="learning-card"></article>
      </div>
    </section>

    <section class="screen summary-screen" data-screen="summary" hidden>
      <div class="page-shell narrow" id="session-summary-content"></div>
    </section>

    <section class="screen" data-screen="analytics" hidden>
      <div class="page-shell">
        <div class="page-heading"><div><span class="eyebrow">Tylko dla Ciebie</span><h1 tabindex="-1">Moje statystyki</h1><p>Wyniki liczone lokalnie z historii ocen i sesji.</p></div><div class="heading-actions"><button id="export-analytics-csv" class="button button-secondary" type="button">Eksport CSV</button><button id="export-analytics-json" class="button button-secondary" type="button">Eksport JSON</button><button id="reset-analytics" class="button button-ghost" type="button">Wyczyść historię</button></div></div>
        <div id="analytics-content"></div>
      </div>
    </section>

    <section class="screen" data-screen="settings" hidden>
      <div class="page-shell narrow">
        <div class="page-heading"><div><span class="eyebrow">Personalizacja</span><h1 tabindex="-1">Ustawienia</h1><p>Opcje dotyczą wyłącznie Twojego anonimowego profilu.</p></div></div>
        <div class="settings-stack">
          <section class="settings-card tts-settings"><div><h2>Audio w sesjach</h2><p>Synteza mowy działa lokalnie przez funkcje przeglądarki. Profil „Biuro” blokuje dźwięk, a „Wymowa” wymusza pełne TTS tylko w swojej sesji.</p></div><div class="tts-controls"><label>Tryb<select data-audio-mode-select><option value="off">Wyłączone</option><option value="pronunciation">Tylko wymowa</option><option value="full">Pełne TTS</option></select></label><label>Głos<select id="tts-voice-select"><option value="">Automatyczny głos niemiecki</option></select></label><label>Tempo <span id="tts-rate-output">0,9×</span><input id="tts-rate-range" type="range" min="0.6" max="1.4" step="0.05" value="0.9"></label><button id="tts-test" class="button button-secondary" type="button">Odsłuchaj próbkę</button><small id="tts-support-status"></small></div></section>
          <section class="settings-card"><div><h2>Motyw</h2><p>Jasny, ciemny albo zgodny z ustawieniem systemu.</p></div><div class="segmented-control"><button type="button" data-theme-choice="light">Jasny</button><button type="button" data-theme-choice="system">System</button><button type="button" data-theme-choice="dark">Ciemny</button></div></section>
          <section class="settings-card"><div><h2>Domyślny temat</h2><p>Filtr obowiązuje przy budowaniu kolejnej sesji.</p></div><select data-topic-select><option value="all">Wszystkie tematy</option></select></section>
          <section class="settings-card"><div><h2>Cel tygodniowy</h2><p>Dzień zalicza się po wykonaniu ustawionej minimalnej liczby odpowiedzi.</p></div><div class="goal-settings"><label>Dni w tygodniu<input id="weekly-goal-days" type="number" min="1" max="7" step="1"></label><label>Kart dziennie<input id="weekly-goal-cards" type="number" min="1" max="100" step="1"></label></div></section>
          <section class="settings-card experimental"><div><h2>Pomóż testować metody</h2><p>Dobrowolny eksperyment porównuje kolejność blokową i mieszaną. Przydział oraz wyniki pozostają lokalne.</p></div><label class="switch-only"><input id="experiment-opt-in" type="checkbox" role="switch"><span></span></label><div id="experiment-details" class="experiment-details" hidden></div></section>
          <section class="settings-card"><div><h2>Tutorial metod</h2><p>Możesz ponownie zobaczyć krótkie objaśnienie aktywnego przypominania, odstępów i mieszania.</p></div><button class="button button-secondary" data-open-onboarding type="button">Otwórz tutorial</button></section>
        </div>
      </div>
    </section>

    <section class="screen" data-screen="recovery" hidden>
      <div class="page-shell narrow">
        <div class="page-heading"><div><span class="eyebrow">Bez loginu i hasła</span><h1 tabindex="-1">Zapis i odzyskiwanie</h1><p>Na tym urządzeniu stan wraca automatycznie. Passkey pozwala potwierdzić ten sam anonimowy profil na innym urządzeniu.</p></div><span id="network-status" class="status-pill">Online</span></div>
        <div id="recovery-status" class="recovery-status local"></div>
        <section class="recovery-card">
          <div><h2>Anonimowy sejf</h2><p>Zaszyfrowana kopia stanu jest przechowywana przez PHP. Dostęp wymaga bezpiecznego tokenu urządzenia lub passkey — sygnały środowiskowe nigdy nie otwierają danych samodzielnie.</p></div>
          <div class="recovery-actions"><button id="sync-now" class="button button-secondary" type="button" hidden>Synchronizuj teraz</button><button id="register-passkey" class="button button-primary" type="button" hidden>Dodaj passkey</button><button id="recover-passkey" class="button button-primary" type="button">Odzyskaj przez passkey</button></div>
        </section>
        <section class="recovery-card settings-list">
          <label class="switch-row"><input id="auto-sync-toggle" type="checkbox" role="switch"><span><strong>Automatyczna synchronizacja</strong><small>Zapis po zmianach i po powrocie online.</small></span></label>
          <label class="switch-row"><input id="location-toggle" type="checkbox" role="switch"><span><strong>Przybliżona lokalizacja jako wskazówka</strong><small>Wymaga zgody systemowej; współrzędne są zaokrąglane. Nie służy do autoryzacji.</small></span></label>
        </section>
        <section class="recovery-card"><div class="section-heading compact"><div><h2>Urządzenia i passkeys</h2><p>Możesz odwołać pojedyncze urządzenie.</p></div><button id="refresh-devices" class="text-button" type="button">Odśwież</button></div><div id="devices-list"><p class="empty-state">Ładowanie…</p></div></section>
        <section class="recovery-card"><div><h2>Kopia plikowa</h2><p>Eksport JSON działa także offline i pozostaje niezależny od sejfu.</p></div><div class="recovery-actions"><button id="export-state" class="button button-secondary" type="button">Eksportuj JSON</button><label class="button button-ghost file-button">Importuj JSON<input id="import-state-file" type="file" accept="application/json,.json"></label></div></section>
        <section class="danger-zone"><div><h2>Usuń anonimowy profil serwerowy</h2><p>Kasuje sejf, urządzenia i passkeys na serwerze. Lokalny stan pozostanie w tej przeglądarce.</p></div><button id="delete-profile" class="button button-danger" type="button">Usuń profil</button></section>
      </div>
    </section>

    <section id="fatal-error" class="fatal-error" hidden></section>
  </main>

  <footer class="site-footer"><span>goethe.pl · wersja 4.1.0</span><span>Postęp lokalny + opcjonalny anonimowy sejf</span></footer>

  <nav class="mobile-nav" aria-label="Nawigacja mobilna">
    <button type="button" data-screen-link="dashboard"><span>⌂</span>Plan</button>
    <button type="button" data-screen-link="analytics"><span>▥</span>Wyniki</button>
    <button type="button" data-screen-link="settings"><span>⚙</span>Opcje</button>
    <button type="button" data-screen-link="recovery"><span>⌁</span>Sejf</button>
  </nav>

  <dialog id="onboarding-dialog" class="onboarding-dialog">
    <button id="onboarding-close" class="dialog-close" type="button" aria-label="Zamknij">×</button>
    <div id="onboarding-slide"></div>
    <div id="onboarding-dots" class="onboarding-dots"></div>
    <div class="dialog-actions"><button id="onboarding-back" class="button button-ghost" type="button">Wstecz</button><button id="onboarding-next" class="button button-primary" type="button">Dalej</button></div>
  </dialog>

  <div id="toast-region" class="toast-region" aria-live="polite" aria-atomic="false"></div>
  <noscript><div class="noscript">Ta aplikacja wymaga JavaScript do zapisu postępu i prowadzenia sesji.</div></noscript>
</body>
</html>
