# Lista zmian

## 4.1.0 — 2026-08-29

### Architektura

- dodano rzeczywiste JSON Schema, plik Protocol Buffers i katalog URI DSL;
- dodano rejestr URI, który odrzuca niezarejestrowane komendy i zdarzenia;
- rozszerzono manifesty feature-pakietów o `provides`, `consumes`, `commands` i `events`;
- rejestr pakietów weryfikuje zależności, capability, duplikaty dostawców i cykle;
- dodano kompletny szablon własnego pakietu i test granic importów.

### Stan i zgodność

- podniesiono schemat lokalnego stanu z v4 do v5;
- dodano idempotentną migrację v4 → v5 oraz import starszej kartoteki;
- dodano fixture’y i testy migracji, normalizacji oraz odrzucenia zbyt nowego schematu;
- nowy stan przechowuje wybór głosu TTS, tempo, styl interleavingu i cel tygodniowy.

### Nauka i UX

- dodano strategie mieszania: losowe, umiarkowane ABCA oraz małe bloki AABB;
- estymacja sesji uwzględnia średni rzeczywisty czas z ostatnich sesji i pokazuje zakres;
- dodano cel tygodniowy oraz postęp bezpośrednio na dashboardzie;
- tematy pokazują liczbę dostępnych kart;
- onboarding łączy metody z konkretnymi profilami.

### Audio

- dodano listę dostępnych głosów niemieckich, wybór głosu, tempo i próbkę TTS;
- profil „Biuro — cicho” wymusza brak audio dla swojej sesji;
- profil „Wymowa” wymusza pełne TTS dla swojej sesji;
- manualny przycisk odsłuchu znika w sesji całkowicie wyciszonej.

### Analityka

- dodano wyniki według tematów i automatyczne wskazanie słabszego obszaru;
- podsumowanie pokazuje rzeczywisty czas na kartę;
- dodano eksport JSON i CSV bez treści odpowiedzi;
- ograniczono dane przechowywane w podsumowaniach do agregatów.

### Stabilność i testy

- poprawiono backend sejfu, który w pierwszym kandydacie 4.1 odrzucał stan v5;
- dodano pełny test integracyjny profilu, CSRF, szyfrowanego sejfu, Origin i rewizji;
- dodano desktop/mobile E2E z kontrolą eksportów prywatności;
- dodano rzeczywisty test instalacji service workera i ponownego uruchomienia offline;
- dodano E2E passkey z wirtualnym autentykatorem CTAP2 i odzyskaniem na świeżym urządzeniu;
- brama wydania obejmuje 17 grup testów podstawowych oraz dwa testy przeglądarkowe.

### PWA i wdrożenie

- uzupełniono manifest, service worker, stronę offline oraz ikony PNG/SVG;
- service worker ma wersjonowany cache i usuwa stare wydania;
- dodano `.htaccess` z kanonicznym przekierowaniem `www.goethe.pl` → `goethe.pl`;
- rozbudowano health check o pliki wydania, sekret, zapis atomowy i ostrzeżenia produkcyjne;
- dodano pełną dokumentację wdrożenia, checklistę, troubleshooting oraz plan testów urządzeń.
