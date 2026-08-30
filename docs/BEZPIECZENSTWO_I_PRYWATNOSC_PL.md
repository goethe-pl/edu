# Bezpieczeństwo i prywatność

## Model dostępu

- lokalny postęp jest dostępny dla profilu przeglądarki;
- znane urządzenie ma ciasteczko HttpOnly i niezależny sekret w localStorage;
- nowe urządzenie potwierdza dostęp passkey/WebAuthn;
- sam IP, lokalizacja, język, ekran ani strefa czasowa nie autoryzują odczytu danych.

## Dane serwerowe

Sejf przechowuje zaszyfrowaną migawkę i metadane wymagane do rewizji, urządzeń oraz passkeys. Szyfrowanie używa XChaCha20-Poly1305, jeżeli dostępne jest Sodium, albo AES-256-GCM przez OpenSSL. Administrator serwera posiada sekret instalacji, więc jest to szyfrowanie danych w spoczynku, a nie pełne E2E względem administratora.

## Sygnały środowiskowe

Dopuszczone są ograniczone, zgrubne sygnały służące do oceny ryzyka i nazwania urządzenia. Dokładna geolokalizacja wymaga zgody i jest zaokrąglana. Projekt nie używa canvas, WebGL, WebAudio, listy fontów ani GPU fingerprintingu jako poświadczenia.

## Analityka

Domyślnie nie ma centralnej analityki. Lokalny log obejmuje rodzaj karty, temat, format, kierunek, ocenę, podobieństwo i czas, lecz nie wpisany tekst. Eksport CSV/JSON zachowuje tę samą zasadę. Eksperyment A/B jest opt-in i lokalny.

## Nagłówki i transport

`index.php` ustawia CSP, `frame-ancestors 'none'`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` i HSTS na HTTPS. API przyjmuje POST, kontroluje Origin/Referer, CSRF, limity, rozmiar stanu i rewizję.

## Operacje administratora

- wykonuj backup sekretu i katalogu danych;
- nie loguj pełnych tokenów, kluczy ani payloadów stanu;
- ogranicz dostęp do katalogu danych;
- aktualizuj PHP i OpenSSL;
- po incydencie odwołaj urządzenia, przeanalizuj audit i poinformuj użytkowników zgodnie z prawem;
- rotacja `GOETHE_APP_SECRET` wymaga kontrolowanego przeszyfrowania wszystkich sejfów.
