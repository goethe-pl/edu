# Raport testów Goethe 4.1.0

**Data bramy wydania:** 29 sierpnia 2026  
**Wynik:** kandydat wydania zaakceptowany — brak znanych błędów automatycznych  
**Stan testów podstawowych:** 17 zaliczonych, 0 błędów, 0 pominiętych

Wyniki maszynowe znajdują się w:

- `tests/test-results.json`;
- `tests/api-integration-result.json`;
- `tests/session-simulations.json`;
- `tests/browser-smoke-result.json`;
- `tests/passkey-smoke-result.json`.

## 1. Środowisko referencyjne

- PHP 8.4.23;
- Node.js 22.16.0;
- Python 3.13.5;
- Chromium 144.0.7559.96;
- JSON Schema validator `jsonschema` 4.26.0;
- Playwright dla Python.

Aplikacja produkcyjna nadal wymaga jedynie PHP 8.1+, przeglądarki i HTTPS. Node, Python oraz Playwright są potrzebne wyłącznie do testów deweloperskich.

## 2. Brama statyczna, kontraktowa i jednostkowa — 17/17

| Obszar | Wynik | Zakres |
|---|---:|---|
| Parsowanie danych | OK | 29 plików JSON/webmanifest |
| Schemat kart | OK | walidacja Draft 2020-12 |
| Schemat profili | OK | siedem profili |
| Kontrakt talii | OK | 60 unikalnych kart, rozkład 20/20/20 |
| Kontrakt profili | OK | mix formatów, audio policy, interleaving |
| Feature-pakiety | OK | root manifest + 8 pakietów |
| Granice pakietów | OK | 8 pakietów, 11 capability, brak importów poprzecznych |
| URI DSL | OK | 74 unikalne, poprawne URI |
| PHP | OK | 9 plików — `php -l` |
| JavaScript | OK | 21 plików JS/MJS — `node --check` |
| Testy Node | OK | migracje, silnik sesji, rejestr URI |
| PWA | OK | manifest, 3 ikony, 37 zasobów cache |
| Prywatność runtime | OK | brak CDN, trackerów i zewnętrznych fontów |
| Kompletność wydania | OK | wszystkie wymagane artefakty istnieją i nie są puste |
| HTTP/health | OK | start PHP, index oraz health check |
| API | OK | pełny cykl profilu i sejfu |
| Symulacje | OK | SM-2, „Znowu”, interleaving |

## 3. Test integracyjny API

Automatycznie zweryfikowano:

1. utworzenie anonimowego profilu bez loginu;
2. wiązanie dostępu z ciasteczkiem **i** niezależnym sekretem urządzenia;
3. odrzucenie skopiowanego ciasteczka przy błędnym sekrecie;
4. odrzucenie zapisu bez tokenu CSRF;
5. zapis i odczyt migawki o schemacie v5;
6. poprawne odszyfrowanie i zgodność danych po round-tripie;
7. konflikt rewizji HTTP 409;
8. zapis kolejnej prawidłowej rewizji;
9. listowanie bieżącego urządzenia;
10. odrzucenie niedozwolonego Origin;
11. usunięcie profilu i danych serwerowych.

### Defekt znaleziony podczas testów

Pierwsza wersja kandydata 4.1 zapisywała lokalnie stan v5, ale endpoint sejfu akceptował maksymalnie v4. Powodowałoby to ciche niepowodzenie automatycznej synchronizacji. Walidację backendu poprawiono do v5, a scenariusz dodano jako trwały test regresji `tests/api_integration.py`.

## 4. Test przeglądarkowy

### Desktop 1280 × 900

Zaliczono:

- start aplikacji bez błędu fatalnego;
- widoczność siedmiu profili;
- sesję „Aktywna pamięć” z jedną kartą;
- odsłonięcie, ocenę i podsumowanie;
- przejście do statystyk;
- eksport CSV i JSON;
- potwierdzenie, że eksport nie zawiera wpisanej odpowiedzi użytkownika;
- ustawienia TTS;
- motyw ciemny;
- zapis stanu `goethe://state/v5` i odczyt po przeładowaniu;
- brak poziomego przepełnienia i błędów konsoli.

### Mobile 390 × 844

Zaliczono uruchomienie, selector profili, widoczność startu, brak poziomego przepełnienia i brak błędów konsoli.

### PWA/offline 1024 × 768

Zaliczono instalację service workera, przejęcie kontroli po przeładowaniu, odcięcie sieci, ponowne wejście przez cache, pełny bootstrap interfejsu offline, prawidłowy status „Offline” oraz brak błędów konsoli. API i operacje zapisu serwerowego nie są cache’owane.

## 5. WebAuthn/passkey — wirtualny autentykator CTAP2

Test E2E wykonał pełny scenariusz:

1. uruchomienie rezydentnego autentykatora CTAP2 z weryfikacją użytkownika;
2. rejestracja discoverable credential dla RP ID `localhost`;
3. ukończenie karty i synchronizacja stanu v5;
4. usunięcie cookies, localStorage i lokalnej tożsamości urządzenia;
5. utworzenie tymczasowego, pustego profilu na „nowym urządzeniu”;
6. uwierzytelnienie istniejącym passkey;
7. dołączenie nowego urządzenia do pierwotnego profilu;
8. przywrócenie karty postępu z zaszyfrowanego sejfu;
9. potwierdzenie dwóch urządzeń i jednego passkey;
10. brak błędów konsoli.

Ten test sprawdza przepływ kryptograficzny i logikę aplikacji, ale nie zastępuje synchronizacji passkeys przez rzeczywiste konta Apple, Google lub Microsoft.

## 6. Trzy symulacje CLI

1. Pięć kolejnych ocen „Dobre”: interwały `1 → 3 → 7 → 21 → 60 dni`.
2. Ocena „Znowu”: karta wraca w tej samej sesji, a późniejsze „Dobre” rozpoczyna interwał od jednego dnia.
3. „Mieszana B1”: 18 kart przeplata trzy talie, a profil ma cztery aktywne formaty.

Dodatkowe testy jednostkowe porównują strategie mieszania `random`, `balanced` i `blocks` oraz wymuszanie polityk audio profili „Biuro” i „Wymowa”.

## 7. Czego automatyzacja nie potwierdza

Przed publicznym uruchomieniem trzeba nadal wykonać ręcznie:

- passkeys: iOS/macOS, Android/Google Password Manager oraz Windows Hello;
- instalację, aktualizację i offline PWA na iOS, Androidzie i desktopie;
- jakość oraz dostępność głosów `de-*` na różnych systemach;
- konfigurację konkretnego Pleska, PHP-FPM, TLS i backupów;
- audyt dostępności z VoiceOver/NVDA/TalkBack;
- audyt językowy wszystkich kart przez nauczyciela;
- ocenę prawną polityki prywatności, retencji i opcjonalnej lokalizacji.

Macierz czynności znajduje się w `docs/TEST_PLAN_PL.md` i `docs/CHECKLISTA_PRODUKCJA_PL.md`.
