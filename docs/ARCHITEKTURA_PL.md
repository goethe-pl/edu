# Architektura Goethe 4.1

## 1. Warstwy

1. **Powłoka aplikacji** — `index.php`, `assets/css/app.css`, `assets/js/app.js`.
2. **Rdzeń domenowy** — stan, migracje, rejestr URI, silnik sesji i klient API w `assets/js/core/`.
3. **Feature-pakiety** — niezależne moduły w `features/`.
4. **Konfiguracja i treści** — profile, manifesty, karty i katalog URI w `config/` oraz `data/`.
5. **Backend odzyskiwania** — endpoint CQRS w `api/index.php` i biblioteki PHP.
6. **Kontrakty** — JSON Schema w `schemas/` i protobuf w `proto/`.
7. **Weryfikacja** — testy w `tests/`.

## 2. Feature-pakiety

Aktywne pakiety:

| Pakiet | Odpowiedzialność | Główne capability |
|---|---|---|
| dashboard | profile, plan dnia, limit, cel tygodniowy | `goethe://capability/day-plan/v1` |
| modes | przebieg kart, quiz, pisanie, ocena | `goethe://capability/session-runner/v1` |
| audio | przeglądarkowe TTS | `goethe://capability/browser-tts/v1` |
| analytics | statystyki i podsumowanie | `goethe://capability/local-analytics/v1` |
| topics | filtr tematów i tagów | `goethe://capability/topic-filter/v1` |
| onboarding | objaśnienie metod | `goethe://capability/method-onboarding/v1` |
| experiments | lokalny opt-in A/B | `goethe://capability/local-experiments/v1` |
| recovery | sejf, passkey i urządzenia | `goethe://capability/anonymous-recovery/v1` |

`FeatureRegistry` najpierw ładuje manifesty, buduje graf zależności i sprawdza usługi. Dopiero później importuje `index.js` w kolejności topologicznej. Obiekt zwrócony przez `activate()` jest publicznym API capability.

## 3. Reguły granic

- Feature może importować pliki rdzenia.
- Feature nie importuje `features/<inny-feature>/index.js` ani prywatnych helperów innego pakietu.
- Współpraca przebiega przez `context`, publiczne capability i zdarzenia.
- Każda nowa capability ma stabilny URI oraz właściciela.
- Dwie aktywne funkcje nie mogą dostarczać tego samego URI capability.
- Zależności nie mogą tworzyć cyklu.

Reguły są sprawdzane przez `tests/test_feature_boundaries.py`.

## 4. CQRS i event log

Polecenie przechodzi przez `EventStore.dispatch(commandUri, payload)`. Rejestr URI sprawdza identyfikator, reducer aktualizuje stan, a następnie powstaje zdarzenie. Zdarzenia używane do lokalnej analityki trafiają do ograniczonego logu ostatnich 3000 wpisów.

Backend używa tego samego stylu URI w polu `command` lub `query`. Stan edukacyjny pozostaje po stronie klienta; backend zapisuje zaszyfrowaną migawkę z rewizją.

## 5. Model stanu v5

Główne części:

- `meta` — wersja schematu, aplikacji, rewizje i historia migracji;
- `settings` — profil, audio, temat, interleaving, cele i prywatność;
- `progress` — harmonogram każdej karty;
- `activeSession` — wznowienie niedokończonej sesji;
- `sessions` — maksymalnie 365 agregatów ukończonych sesji;
- `analytics.events` — maksymalnie 3000 zdarzeń lokalnych;
- `recovery` — wyłącznie stan synchronizacji i publiczne wskazówki urządzeń.

## 6. Silnik nauki

Harmonogram bazowy: 1, 3, 7, 21 i 60 dni. „Znowu” ustawia krótkie ponowienie w tej samej sesji. Format ćwiczenia nie tworzy osobnego harmonogramu — karta ma jeden wspólny stan postępu.

Interleaving:

- `random` — pełne tasowanie;
- `balanced` — round-robin po taliach i ograniczanie powtórzeń formatu;
- `blocks` — małe, dwuelementowe bloki talii;
- `topic-block` — osobne sortowanie tematyczne dla profilu tematycznego.

## 7. Odzyskiwanie

Znane urządzenie używa ciasteczka HttpOnly i niezależnego sekretu urządzenia w pamięci lokalnej. Nowe urządzenie używa passkey/WebAuthn. Sygnały środowiskowe są wskaźnikami ryzyka, nigdy samodzielnym poświadczeniem.

## 8. PWA

Service worker cache’uje wyłącznie powłokę, konfigurację, treści i moduły GET. Nie przechwytuje `/api/` ani operacji zapisu. Nawigacja używa network-first z fallbackiem do lokalnej powłoki i strony offline.
