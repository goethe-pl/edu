# Wdrożenie Goethe 4.1 na Plesk

## Wymagania

- domena kanoniczna `https://goethe.pl`;
- PHP 8.1+;
- OpenSSL; Sodium jest zalecane;
- możliwość ustawienia zmiennych środowiskowych;
- katalog zapisu poza `httpdocs`;
- certyfikat TLS ważny dla domeny.

MySQL, Composer, Node.js i zewnętrzny API TTS nie są potrzebne w runtime.

## Krok 1 — pliki

Rozpakuj ZIP lokalnie i wyślij przez SFTP **zawartość katalogu `goethe`** do `httpdocs`. Zachowaj pliki `.htaccess`.

## Krok 2 — prywatny katalog

Utwórz przykładowo:

```text
/var/www/vhosts/goethe.pl/private/goethe
```

Nadaj właścicielowi procesu PHP prawa odczytu i zapisu. Nie ustawiaj `777`; zacznij od `700` dla katalogu i `600` dla plików.

## Krok 3 — sekret

Wygeneruj raz:

```bash
openssl rand -base64 48
```

Ustaw wynik jako `GOETHE_APP_SECRET` i wykonaj prywatną kopię administracyjną. Zmiana sekretu bez migracji uniemożliwi odczyt istniejących sejfów.

## Krok 4 — zmienne

```text
GOETHE_DATA_DIR=/var/www/vhosts/goethe.pl/private/goethe
GOETHE_APP_SECRET=<wartość z poprzedniego kroku>
GOETHE_RP_ID=goethe.pl
GOETHE_ORIGINS=https://goethe.pl
```

Jeżeli środowisko Pleska nie przekazuje zmiennych do PHP-FPM, ustaw je w panelu „Additional configuration directives” lub w konfiguracji puli PHP zgodnie z możliwościami hostingu.

## Krok 5 — domena

`.htaccess` przekierowuje dokładny host `www.goethe.pl` do `goethe.pl` kodem 308. Skonfiguruj analogiczne przekierowanie również w warstwie nginx Pleska, jeżeli nginx obsługuje żądanie przed Apache.

Nie zmieniaj później RP ID. Passkeys utworzone dla innej domeny testowej nie staną się passkeys produkcyjnymi.

## Krok 6 — health check

Otwórz:

```text
https://goethe.pl/api/health.php
```

Status HTTP 200 i `ok: true` oznaczają brak błędów wymaganych. `ready-with-warnings` może wskazywać brak Sodium albo niekanoniczny host; ostrzeżenia trzeba świadomie ocenić.

Po odbiorze produkcyjnym rozważ ograniczenie dostępu do health checka na poziomie serwera albo pozostawienie tylko nieszkodliwych informacji.

## Krok 7 — test odbiorczy

1. Wyczyść dane witryny.
2. Otwórz stronę w jasnym i ciemnym motywie.
3. Ukończ sesję jednej karty.
4. Odśwież i sprawdź zachowanie postępu.
5. Włącz TTS, sprawdź głos i tempo.
6. Zainstaluj PWA i uruchom ponownie offline.
7. Utwórz passkey na produkcyjnej domenie.
8. Odzyskaj profil na drugim rzeczywistym urządzeniu.
9. Odwołaj urządzenie testowe.
10. Sprawdź eksport/import JSON oraz eksport analityki CSV.

Pełna lista: `CHECKLISTA_PRODUKCJA_PL.md`.
