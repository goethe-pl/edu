# Migracja 4.0 → 4.1

## Stan lokalny

Wersja 4.1 zapisuje stan jako `goethe://state/v5`. Przy pierwszym uruchomieniu odczytuje `goethe://state/v4`, dodaje brakujące ustawienia i zapisuje v5. Klucz v4 pozostaje nietknięty.

Nowe pola:

- `settings.ttsVoiceURI`;
- `settings.ttsRate`;
- `settings.interleavingStyle`;
- `settings.weeklyGoalDays`;
- `settings.weeklyGoalCards`;
- `meta.schemaUri`;
- `meta.migrationHistory`.

Migracja normalizuje także rekordy postępu i ogranicza wartości ustawień do bezpiecznych zakresów.

## Backend

Format migawki jest dla backendu dokumentem JSON, dlatego sejfy 4.0 mogą zostać odczytane, a klient 4.1 zmigruje ich zawartość. Nie zmieniaj `GOETHE_APP_SECRET`, katalogu danych ani RP ID podczas aktualizacji.

## Procedura

1. Wykonaj backup plików 4.0, katalogu danych i sekretu.
2. Zatrzymaj wdrożenia równoległe.
3. Wgraj 4.1 z zachowaniem `.htaccess`.
4. Otwórz health check.
5. Na kopii profilu przetestuj migrację, ukończ jedną kartę i wykonaj synchronizację.
6. Sprawdź, że w localStorage istnieje v5 i historia migracji zawiera `4 → 5`.
7. Dopiero po okresie obserwacji rozważ usunięcie starego klucza v4 po stronie klienta.

Rollback do 4.0 nie rozumie v5, ale zachowany klucz v4 umożliwia powrót do stanu sprzed migracji. Postęp wykonany wyłącznie w 4.1 nie zostanie automatycznie scalony z 4.0.
