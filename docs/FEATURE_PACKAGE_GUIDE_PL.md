# Jak napisać własny feature-pakiet

## 1. Skopiuj szablon

```bash
cp -R features/_template features/my-feature
```

Zmień `id`, `uri` i nazwę capability w `feature.json`.

## 2. Zdefiniuj kontrakt

```json
{
  "id": "my-feature",
  "uri": "goethe://feature/my-feature/v1",
  "version": "0.1.0",
  "entry": "./index.js",
  "dependsOn": ["analytics"],
  "provides": ["goethe://capability/my-feature/v1"],
  "consumes": ["goethe://capability/local-analytics/v1"],
  "commands": [],
  "events": ["goethe://event/card/graded/v1"]
}
```

`dependsOn` steruje kolejnością uruchamiania. `consumes` dokumentuje wymagane publiczne API. `commands` i `events` są kontraktem wejść/wyjść pakietu.

## 3. Zaimplementuj publiczne API

```js
export async function activate(context, descriptor) {
  const analytics = context.registry.service('goethe://capability/local-analytics/v1');
  return {
    id: descriptor.id,
    run() {
      analytics.renderStats();
    },
  };
}
```

Nie importuj bezpośrednio pliku `features/analytics/index.js`.

## 4. Dodaj pakiet do rejestru

W `config/features.json` dodaj wpis z `id`, `uri`, `version`, `enabled` i `manifest`.

## 5. Rozszerzenie CQRS

Dla nowej komendy zarejestruj URI i handler przez `context.store.registerCommand()`. Handler zwraca zdarzenie. Dodaj oba URI do manifestu i `config/uri-catalog.json`.

## 6. Schemat i wersjonowanie

- konfiguracja feature’u powinna mieć JSON Schema;
- breaking change w publicznym API wymaga nowej wersji URI;
- migracja stanu feature’u musi być idempotentna;
- pakiet powinien działać po wyłączeniu innych funkcji, których nie deklaruje.

## 7. Testy

```bash
python tests/test_feature_boundaries.py
python tests/run_tests.py
```

Brama wydania sprawdza manifest, entry point, capability, zależności, cykle i importy między pakietami.
