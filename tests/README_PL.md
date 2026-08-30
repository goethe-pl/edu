# Uruchamianie testów Goethe 4.1

## Wymagania deweloperskie

- PHP 8.1+;
- Node.js 20+;
- Python 3.11+;
- Chromium lub Chrome;
- pakiety Python z `tests/requirements-dev.txt`.

Instalacja zależności testowych:

```bash
python3 -m pip install -r tests/requirements-dev.txt
```

## Pełna brama

```bash
bash tests/run_release_gate.sh
```

Brama uruchamia testy kontraktów, migracji, API, symulacje, desktop/mobile E2E oraz WebAuthn z wirtualnym autentykatorem. Na końcu generuje i weryfikuje `RELEASE_MANIFEST.json`.

Przeglądarkę można wskazać jawnie:

```bash
GOETHE_TEST_BROWSER=/ścieżka/do/chromium bash tests/run_release_gate.sh
```

Środowisko firmowe z polityką `URLBlocklist` może blokować testowy `localhost`. W takim przypadku użyj niezarządzanej przeglądarki testowej albo dodaj lokalny origin do allowlisty. Nie wyłączaj polityk na komputerze produkcyjnym.

## Szybsze zestawy

```bash
python3 tests/run_tests.py
python3 tests/browser_smoke.py
python3 tests/passkey_smoke.py
```

Wyniki JSON są zapisywane obok skryptów. Testy używają katalogów tymczasowych i nie modyfikują danych produkcyjnych.
