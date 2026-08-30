# Katalog URI DSL

Źródłem maszynowym jest `config/uri-catalog.json`. Identyfikator ma postać:

```text
goethe://<rodzaj>/<obszar>/<akcja>/v<wersja>
```

Rodzaje: `command`, `event`, `query`, `feature`, `profile`, `schema`, `capability`, `device` i `state`.

## Najważniejsze identyfikatory

| URI | Znaczenie |
|---|---|
| `goethe://command/session/start/v1` | rozpoczęcie sesji |
| `goethe://command/card/grade/v1` | zapis oceny i nowego harmonogramu |
| `goethe://event/card/graded/v1` | zdarzenie używane przez analitykę |
| `goethe://schema/state/v5` | bieżący schemat stanu |
| `goethe://feature/audio/v1` | pakiet audio |
| `goethe://capability/browser-tts/v1` | publiczne API TTS |
| `goethe://profile/session/mixed-b1/v1` | preset mieszany |
| `goethe://command/vault/save/v1` | zapis migawki na serwerze |
| `goethe://query/vault/load/v1` | odczyt migawki |

## Reguły

- URI jest trwałym identyfikatorem kontraktu, nie ścieżką pliku.
- Zmiana znaczenia łamiąca kompatybilność wymaga nowego `/vN`.
- Literówki są odrzucane przez `UriRegistry`.
- Nowy feature dodaje swoje URI do manifestu oraz katalogu.
- Komenda i zdarzenie nie powinny współdzielić tego samego URI.
- URI nie zawiera danych użytkownika ani identyfikatorów kart.

Test `URI catalog` sprawdza format, unikalność i kompletność kontraktów pakietów.
