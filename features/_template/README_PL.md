# Szablon feature-pakietu

1. Skopiuj katalog `_template` pod nową nazwą.
2. Zmień `id`, `uri`, `version`, `provides`, `consumes`, `commands` i `events`.
3. Dopisz pakiet do `config/features.json` z polem `manifest`.
4. Eksportuj wyłącznie `activate(context, descriptor)`; zwrócony obiekt jest publicznym API pakietu.
5. Nie importuj `features/<inny-pakiet>/...`. Współpraca między pakietami przechodzi przez deklarowaną capability i `context.registry.service(uri)`.
6. Uruchom `python tests/run_tests.py`. Test granic odrzuci niedozwolone importy i brakujące kontrakty.
