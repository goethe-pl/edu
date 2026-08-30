# Checklista produkcyjna

## Serwer

- [ ] PHP co najmniej 8.1.
- [ ] HTTPS bez błędów certyfikatu.
- [ ] `GOETHE_RP_ID=goethe.pl`.
- [ ] `GOETHE_ORIGINS=https://goethe.pl`.
- [ ] trwały `GOETHE_APP_SECRET` zapisany w bezpiecznym backupie.
- [ ] `GOETHE_DATA_DIR` poza `httpdocs`.
- [ ] prawa katalogu bez `777`.
- [ ] `api/health.php` zwraca HTTP 200.
- [ ] `www.goethe.pl` przekierowuje 308 do `goethe.pl`.
- [ ] backup katalogu danych jest szyfrowany i ma politykę retencji.

## Aplikacja

- [ ] wszystkie siedem profili jest widocznych;
- [ ] trzy strategie interleavingu budują różne kolejki;
- [ ] profil „Biuro” pozostaje cichy mimo globalnego TTS;
- [ ] profil „Wymowa” odtwarza pełne TTS;
- [ ] limit nowych kart i czas sesji działają;
- [ ] podsumowanie, streak i cel tygodniowy aktualizują się;
- [ ] eksport JSON/CSV otwiera poprawne pliki;
- [ ] import stanu v4 prowadzi do schematu v5;
- [ ] PWA aktualizuje się po zmianie wersji cache.

## Urządzenia

- [ ] Windows 11 + Chrome;
- [ ] Windows 11 + Edge;
- [ ] macOS + Safari;
- [ ] macOS + Chrome;
- [ ] Android + Chrome;
- [ ] iOS + Safari;
- [ ] telefon 360–430 px;
- [ ] desktop 1280 px i 1920 px;
- [ ] klawiatura bez myszy;
- [ ] `prefers-reduced-motion`.

## Passkeys

- [ ] rejestracja na `https://goethe.pl`;
- [ ] odzyskanie na nowym urządzeniu;
- [ ] conditional mediation tam, gdzie wspierane;
- [ ] anulowanie systemowego promptu bez utraty lokalnego stanu;
- [ ] odwołanie urządzenia;
- [ ] odrzucenie nieprawidłowego origin/RP ID;
- [ ] zachowanie po zmianie IP/VPN;
- [ ] test urządzenia współdzielonego.

## Prywatność

- [ ] komunikat o lokalnej analityce jest zgodny z faktycznym ruchem sieciowym;
- [ ] brak trackerów i zewnętrznych fontów;
- [ ] lokalizacja wymaga zgody;
- [ ] fingerprint nie jest poświadczeniem;
- [ ] użytkownik może usunąć profil serwerowy;
- [ ] polityka prywatności opisuje retencję i administratora danych.
