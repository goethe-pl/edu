<?php
declare(strict_types=1);

require_once __DIR__ . '/lib/config.php';

header('Content-Type: application/json; charset=UTF-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

$checks = [];
function check_item(string $name, bool $ok, string $detail, bool $required = true): void
{
    global $checks;
    $checks[] = ['name' => $name, 'ok' => $ok, 'required' => $required, 'detail' => $detail];
}

try {
    $config = goethe_config();
    $root = goethe_project_root();
    $documentRoot = realpath((string) ($_SERVER['DOCUMENT_ROOT'] ?? '')) ?: '';
    $dataPath = realpath($config['data_dir']) ?: $config['data_dir'];
    $host = goethe_normalize_host((string) ($_SERVER['HTTP_HOST'] ?? 'localhost'));
    $isLocal = in_array($host, ['localhost', '127.0.0.1'], true);

    check_item('PHP', version_compare(PHP_VERSION, '8.1.0', '>='), PHP_VERSION . ' (wymagane ≥ 8.1)');
    check_item('HTTPS', goethe_is_https() || $isLocal, goethe_is_https() ? 'aktywne' : ($isLocal ? 'localhost — dozwolone testowo' : 'brak'));
    check_item('Katalog danych', is_dir($dataPath) && is_writable($dataPath), basename(dirname($dataPath)) . '/' . basename($dataPath));
    check_item('Dane poza document root', $documentRoot === '' || !str_starts_with($dataPath, $documentRoot), $documentRoot === '' ? 'nie można ustalić DOCUMENT_ROOT' : ($documentRoot === '' || !str_starts_with($dataPath, $documentRoot) ? 'tak' : 'nie — użyj GOETHE_DATA_DIR'), false);
    check_item('Sodium', function_exists('sodium_crypto_aead_xchacha20poly1305_ietf_encrypt'), function_exists('sodium_crypto_aead_xchacha20poly1305_ietf_encrypt') ? 'XChaCha20-Poly1305' : 'brak — zostanie użyty AES-256-GCM', false);
    check_item('OpenSSL szyfrowanie', function_exists('openssl_encrypt'), defined('OPENSSL_VERSION_TEXT') ? OPENSSL_VERSION_TEXT : 'brak');
    check_item('OpenSSL podpisy', function_exists('openssl_verify'), function_exists('openssl_verify') ? 'aktywne' : 'brak');
    check_item('JSON', extension_loaded('json'), extension_loaded('json') ? 'aktywne' : 'brak');
    check_item('Losowość kryptograficzna', function_exists('random_bytes'), 'random_bytes');
    check_item('Sekret instalacji', strlen((string) $config['secret']) >= 32, getenv('GOETHE_APP_SECRET') ? 'zmienna środowiskowa' : 'trwały plik prywatny');
    check_item('RP ID', $config['rp_id'] !== '', $config['rp_id']);
    check_item('RP ID produkcyjny', $isLocal || $config['rp_id'] === 'goethe.pl', $isLocal ? 'test lokalny' : $config['rp_id'], false);
    check_item('Origin', count($config['origins']) > 0, implode(', ', $config['origins']));
    check_item('Domena kanoniczna', $isLocal || $host !== 'www.goethe.pl', $host === 'www.goethe.pl' ? 'przekieruj na goethe.pl' : $host, false);

    $requiredFiles = [
        $root . '/manifest.webmanifest',
        $root . '/sw.js',
        $root . '/data/cards-b1.json',
        $root . '/config/features.json',
        $root . '/config/profiles.json',
        $root . '/schemas/state.schema.json',
        $root . '/schemas/feature-package.schema.json',
    ];
    $missing = array_values(array_filter($requiredFiles, static fn(string $path): bool => !is_readable($path)));
    check_item('Pliki wydania', count($missing) === 0, count($missing) === 0 ? 'kompletne' : 'brak: ' . implode(', ', array_map('basename', $missing)));

    $probe = $dataPath . DIRECTORY_SEPARATOR . '.health-' . bin2hex(random_bytes(6));
    $written = @file_put_contents($probe, 'ok', LOCK_EX) !== false;
    $readBack = $written && @file_get_contents($probe) === 'ok';
    if (is_file($probe)) @unlink($probe);
    check_item('Próba zapisu atomowego', $written && $readBack, $written && $readBack ? 'zapis/odczyt/usunięcie OK' : 'nieudana');
} catch (Throwable $error) {
    check_item('Inicjalizacja', false, $error->getMessage());
}

$requiredFailures = array_filter($checks, static fn(array $item): bool => $item['required'] && !$item['ok']);
$warnings = array_filter($checks, static fn(array $item): bool => !$item['required'] && !$item['ok']);
$ok = count($requiredFailures) === 0;
http_response_code($ok ? 200 : 503);
echo json_encode([
    'ok' => $ok,
    'status' => $ok ? (count($warnings) ? 'ready-with-warnings' : 'ready') : 'not-ready',
    'app' => 'goethe',
    'version' => '4.1.0',
    'time' => gmdate('c'),
    'checks' => $checks,
], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
