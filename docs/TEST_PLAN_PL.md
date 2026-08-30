# Plan testów ręcznych

## Passkey/WebAuthn

Dla każdej platformy sprawdź rejestrację, użycie na tym samym urządzeniu, odzyskanie na drugim urządzeniu, anulowanie, odwołanie urządzenia oraz błąd po zmianie RP ID. Zapisz wersję systemu, przeglądarki, rodzaj menedżera passkeys i wynik.

## PWA

- instalacja oraz ikona;
- uruchomienie w standalone;
- pierwsze uruchomienie online;
- ponowne uruchomienie offline;
- ukończenie lokalnej sesji offline;
- powrót online i synchronizacja;
- aktualizacja service workera po wdrożeniu nowej wersji;
- brak cache’owania żądań `/api/`.

## TTS

Na Windows, macOS, Android i iOS zapisz listę głosów `de-*`, wybrany głos, tempo 0,6/0,9/1,4, zachowanie po zmianie karty i po opuszczeniu strony. Potwierdź, że „Biuro” nie odtwarza dźwięku, a „Wymowa” działa niezależnie od globalnego przełącznika.

## Migracje

Przetestuj:

- pusty start;
- rzeczywisty stan 4.0;
- starszy stan kartoteki;
- częściowo brakujące ustawienia;
- nieprawidłowe wartości liczbowe;
- plik nowszego, nieobsługiwanego schematu;
- dwukrotne uruchomienie tej samej migracji;
- import kopii i rollback przez zachowany klucz v4.

## Nauka

Dla każdego profilu wykonaj minimum jedną sesję. Sprawdź kierunki, formaty, harmonogram przy ocenach 1–4, ponowienie „Znowu”, limity czasu, temat i wszystkie strategie interleavingu.

## Dostępność

Sprawdź obsługę klawiaturą, widoczny focus, poprawne nagłówki, aria-live, kontrast w obu motywach, powiększenie 200% oraz tryb ograniczonych animacji.
