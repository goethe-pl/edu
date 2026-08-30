# Goethe 4.1.0 — trenażer języka niemieckiego B1

Goethe to bezpłatna aplikacja WWW działająca bez konta i klasycznego logowania. Uczy przez aktywne przypominanie, powtórki w odstępach, quiz, pisanie z pamięci, kontekst oraz opcjonalne TTS. Stan jest zapisywany lokalnie, a anonimowy sejf PHP i passkey mogą służyć do synchronizacji i odzyskiwania.

## Zawartość wydania

- 60 kart B1: 20 rzeczowników, 20 przykładów rekcji i 20 zdań;
- siedem profili sesji oraz własny miks formatów;
- trzy strategie interleavingu: losowa, umiarkowana i małe bloki;
- plan dnia z estymacją opartą na rzeczywistym czasie użytkownika;
- cel tygodniowy, streak, słabsze obszary i eksport analityki JSON/CSV;
- TTS z wyborem dostępnego głosu niemieckiego i tempa;
- motyw jasny, ciemny i systemowy;
- PWA/offline po pierwszym poprawnym załadowaniu;
- lokalny stan v5 z automatyczną, idempotentną migracją v4 → v5;
- anonimowy sejf, urządzenia i WebAuthn/passkeys;
- osiem niezależnych feature-pakietów z manifestami kontraktów;
- JSON Schema, katalog URI DSL i kontrakty Protocol Buffers;
- automatyczne testy statyczne, jednostkowe, HTTP i przeglądarkowe.

## Szybkie wdrożenie na Plesk

1. Prześlij zawartość katalogu `goethe` do `httpdocs` domeny `goethe.pl`.
2. Ustaw PHP 8.1 lub nowszy i aktywuj HTTPS.
3. Utwórz prywatny katalog danych poza `httpdocs`.
4. Ustaw trwałe zmienne:

```text
GOETHE_DATA_DIR=/pełna/ścieżka/poza/httpdocs/goethe
GOETHE_APP_SECRET=<trwały losowy sekret>
GOETHE_RP_ID=goethe.pl
GOETHE_ORIGINS=https://goethe.pl
```

Sekret można wygenerować poleceniem:

```bash
openssl rand -base64 48
```

5. Otwórz `https://goethe.pl/api/health.php` i usuń wszystkie błędy wymagane.
6. Przetestuj kartę, zapis, PWA oraz passkey na rzeczywistych urządzeniach.

Szczegółowa instrukcja: `docs/WDROZENIE_PLESK_PL.md`.

## Weryfikacja wydania

Pełna brama deweloperska:

```bash
bash tests/run_release_gate.sh
```

Testy wymagają zależności opisanych w `tests/README_PL.md`; nie są potrzebne na serwerze produkcyjnym. Wyniki wydania znajdują się w `docs/RAPORT_TESTOW_PL.md`.

## Architektura pakietów

Pakiety znajdują się w `features/<id>/`. Każdy zawiera `feature.json` i `index.js`. Manifest deklaruje:

- zależności `dependsOn`;
- publiczne usługi `provides`;
- wymagane usługi `consumes`;
- używane komendy i zdarzenia;
- wersję oraz stabilny URI.

Rejestr pakietów odrzuca brakujące usługi, dwóch dostawców tej samej capability, cykle oraz niezgodne identyfikatory. Pakiety nie powinny importować prywatnych plików innych pakietów. Szablon znajduje się w `features/_template/`, a przewodnik w `docs/FEATURE_PACKAGE_GUIDE_PL.md`.

## Stan i migracje

Aktualny klucz lokalny to `goethe://state/v5`. Przy uruchomieniu aplikacja:

1. szuka stanu v5;
2. w razie braku odczytuje `goethe://state/v4`;
3. sprawdza rozpoznane formaty starszej kartoteki;
4. przeprowadza migracje w kolejności;
5. normalizuje pola i zapisuje wynik pod v5;
6. nie usuwa starego klucza automatycznie, dzięki czemu pozostaje możliwość ręcznego rollbacku.

Migracje są testowane na fixture’ach i muszą być idempotentne.

## Prywatność

Domyślna analityka jest lokalna. Eksport analityki nie zawiera tekstu wpisywanych odpowiedzi ani danych urządzenia. IP, język, strefa czasowa i opcjonalna przybliżona lokalizacja mogą być używane wyłącznie jako sygnały ryzyka i wskazówki urządzenia; nie otwierają danych. Projekt celowo nie używa canvas, WebGL, audio, font ani GPU fingerprintingu jako mechanizmu autoryzacji.

Na nowym urządzeniu bezpieczne odzyskanie wymaga passkey albo kopii użytkownika. Przeglądarka lub system operacyjny może poprosić o PIN, biometrię bądź inne potwierdzenie obecności użytkownika.

## Testy deweloperskie

```bash
cd goethe
python tests/run_tests.py
python tests/browser_smoke.py
python tests/simulate_sessions.py
```

Raport ostatniego wydania znajduje się w `docs/RAPORT_TESTOW_PL.md`. Testy fizycznej synchronizacji passkeys, instalacji PWA i jakości głosów TTS trzeba wykonać dodatkowo na realnych urządzeniach.
