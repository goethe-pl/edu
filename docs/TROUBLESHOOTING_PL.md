# Częste problemy

## Health check: brak zapisu

Ustaw `GOETHE_DATA_DIR` na katalog istniejący poza `httpdocs` i nadaj prawa użytkownikowi PHP-FPM. Nie używaj globalnego `777`.

## Passkey nie pojawia się

Sprawdź HTTPS, dokładny host, `GOETHE_RP_ID`, `GOETHE_ORIGINS`, zegar serwera i to, czy passkey utworzono już dla produkcyjnej domeny. Passkey z domeny testowej nie pasuje do `goethe.pl`.

## Aplikacja pokazuje starą wersję

Service worker może mieć aktywną poprzednią powłokę. Zamknij wszystkie karty aplikacji, otwórz ponownie i wykonaj odświeżenie. Przy diagnostyce usuń dane witryny dopiero po wykonaniu eksportu stanu.

## Brak niemieckiego głosu TTS

Lista głosów pochodzi z systemu. Zainstaluj niemiecki pakiet mowy w systemie operacyjnym lub wybierz inną przeglądarkę. Funkcja edukacyjna pozostaje dostępna bez audio.

## Synchronizacja zgłasza konflikt rewizji

Nie nadpisuj automatycznie nowszej kopii starszą. Otwórz urządzenie z najnowszym postępem, wykonaj eksport JSON, a następnie zsynchronizuj lub importuj świadomie.

## Import nie działa

Plik musi być JSON-em Goethe lub rozpoznanym starszym stanem. Schemat nowszy niż v5 jest celowo odrzucany, aby starsza aplikacja nie uszkodziła danych.

## `www` i domena główna zachowują się inaczej

Ustal `goethe.pl` jako jedyny origin i przekieruj `www` kodem 308. LocalStorage, service worker i WebAuthn są związane z originem/RP ID.

## CSP blokuje kod

Nie dodawaj zewnętrznych skryptów ani fontów bez świadomej zmiany polityki. Runtime 4.1 nie wymaga CDN. Inline style jest obecnie potrzebny do szerokości i wysokości lokalnych wykresów; skrypty inline nie są używane.
