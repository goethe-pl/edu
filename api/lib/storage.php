<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/http.php';
require_once __DIR__ . '/crypto.php';

function goethe_safe_id(string $value, int $minLength = 8, int $maxLength = 128): string
{
    if (strlen($value) < $minLength || strlen($value) > $maxLength || !preg_match('/^[A-Za-z0-9_.:\-]+$/', $value)) {
        throw new InvalidArgumentException('Nieprawidłowy identyfikator.');
    }
    return $value;
}

function goethe_profile_path(string $profileId): string
{
    goethe_safe_id($profileId);
    $hash = hash('sha256', $profileId);
    $directory = goethe_config()['data_dir'] . '/profiles/' . substr($hash, 0, 2);
    if (!is_dir($directory) && !mkdir($directory, 0700, true) && !is_dir($directory)) {
        throw new RuntimeException('Nie można utworzyć katalogu profilu.');
    }
    return $directory . '/' . $hash . '.json';
}

function goethe_vault_path(string $profileId): string
{
    $hash = hash('sha256', $profileId);
    $directory = goethe_config()['data_dir'] . '/vaults/' . substr($hash, 0, 2);
    if (!is_dir($directory) && !mkdir($directory, 0700, true) && !is_dir($directory)) {
        throw new RuntimeException('Nie można utworzyć katalogu sejfu.');
    }
    return $directory . '/' . $hash . '.vault.json';
}

function goethe_credential_path(string $credentialId): string
{
    return goethe_config()['data_dir'] . '/credentials/' . hash('sha256', $credentialId) . '.json';
}

function goethe_device_index_path(string $deviceId): string
{
    goethe_safe_id($deviceId, 8, 160);
    $name = hash_hmac('sha256', 'device-index:' . $deviceId, goethe_config()['secret']);
    return goethe_config()['data_dir'] . '/devices/' . $name . '.json';
}

function goethe_write_device_index(string $profileId, string $deviceId): void
{
    goethe_atomic_write_json(goethe_device_index_path($deviceId), [
        'profileId' => $profileId,
        'deviceId' => $deviceId,
        'updatedAt' => goethe_iso_now(),
    ]);
}

function goethe_read_device_index(string $deviceId): ?array
{
    try {
        return goethe_read_json_file(goethe_device_index_path($deviceId));
    } catch (Throwable) {
        return null;
    }
}

function goethe_atomic_write_json(string $path, array $value): void
{
    $directory = dirname($path);
    if (!is_dir($directory) && !mkdir($directory, 0700, true) && !is_dir($directory)) {
        throw new RuntimeException('Nie można utworzyć katalogu zapisu.');
    }
    $json = json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    $temporary = $path . '.tmp.' . bin2hex(random_bytes(6));
    if (file_put_contents($temporary, $json, LOCK_EX) === false) {
        throw new RuntimeException('Nie można zapisać pliku tymczasowego.');
    }
    @chmod($temporary, 0600);
    if (!rename($temporary, $path)) {
        @unlink($temporary);
        throw new RuntimeException('Nie można zatwierdzić zapisu.');
    }
}

function goethe_read_json_file(string $path): ?array
{
    if (!is_file($path)) {
        return null;
    }
    $raw = file_get_contents($path);
    if ($raw === false) {
        throw new RuntimeException('Nie można odczytać pliku danych.');
    }
    $value = json_decode($raw, true);
    if (!is_array($value)) {
        throw new RuntimeException('Plik danych jest uszkodzony.');
    }
    return $value;
}

function goethe_with_profile_lock(string $profileId, callable $callback): mixed
{
    $lockPath = goethe_config()['data_dir'] . '/locks/' . hash('sha256', $profileId) . '.lock';
    $handle = fopen($lockPath, 'c+');
    if ($handle === false) {
        throw new RuntimeException('Nie można otworzyć blokady profilu.');
    }
    try {
        if (!flock($handle, LOCK_EX)) {
            throw new RuntimeException('Nie można zablokować profilu.');
        }
        return $callback();
    } finally {
        flock($handle, LOCK_UN);
        fclose($handle);
    }
}

function goethe_load_profile(string $profileId): ?array
{
    return goethe_read_json_file(goethe_profile_path($profileId));
}

function goethe_save_profile(array $profile): void
{
    if (!isset($profile['id'])) {
        throw new InvalidArgumentException('Profil nie ma identyfikatora.');
    }
    $profile['updatedAt'] = goethe_iso_now();
    goethe_atomic_write_json(goethe_profile_path((string) $profile['id']), $profile);
}

function goethe_device_label(): string
{
    $agent = strtolower((string) ($_SERVER['HTTP_USER_AGENT'] ?? ''));
    $browser = str_contains($agent, 'edg/') ? 'Edge'
        : (str_contains($agent, 'firefox/') ? 'Firefox'
        : (str_contains($agent, 'safari/') && !str_contains($agent, 'chrome/') ? 'Safari'
        : (str_contains($agent, 'chrome/') ? 'Chrome' : 'Przeglądarka')));
    $system = str_contains($agent, 'windows') ? 'Windows'
        : (str_contains($agent, 'android') ? 'Android'
        : (str_contains($agent, 'iphone') || str_contains($agent, 'ipad') ? 'iOS/iPadOS'
        : (str_contains($agent, 'mac os') ? 'macOS'
        : (str_contains($agent, 'linux') ? 'Linux' : 'urządzenie'))));
    return $browser . ' · ' . $system;
}

function goethe_normalize_signals(array $signals): array
{
    $allowed = ['locale', 'timezone', 'platform', 'mobile', 'screen', 'colorDepth', 'touch', 'memoryClass', 'coresClass'];
    $normalized = [];
    foreach ($allowed as $key) {
        if (!array_key_exists($key, $signals)) {
            continue;
        }
        $value = $signals[$key];
        if (is_bool($value) || is_numeric($value)) {
            $normalized[$key] = $value;
        } elseif (is_string($value)) {
            $clean = trim($value);
            $normalized[$key] = function_exists('mb_substr') ? mb_substr($clean, 0, 80) : substr($clean, 0, 80);
        }
    }
    ksort($normalized);
    return $normalized;
}

function goethe_device_observation(array $signals): array
{
    $config = goethe_config();
    $ip = goethe_client_ip();
    $normalized = goethe_normalize_signals($signals);
    $location = null;
    if (isset($signals['location']) && is_array($signals['location'])) {
        $lat = max(-90, min(90, round((float) ($signals['location']['lat'] ?? 0) * 2) / 2));
        $lon = max(-180, min(180, round((float) ($signals['location']['lon'] ?? 0) * 2) / 2));
        $location = ['lat' => $lat, 'lon' => $lon];
    }
    return [
        'environmentHash' => hash_hmac('sha256', json_encode($normalized, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), $config['secret']),
        'networkHash' => hash_hmac('sha256', goethe_ip_prefix($ip), $config['secret']),
        'networkHint' => goethe_masked_network_hint($ip),
        'locationBucket' => $location,
        'label' => goethe_device_label(),
    ];
}

function goethe_risk_score(?array $previous, array $current): array
{
    if (!$previous) {
        return ['score' => 0, 'level' => 'new', 'signals' => []];
    }
    $score = 0;
    $signals = [];
    if (($previous['environmentHash'] ?? '') !== ($current['environmentHash'] ?? '')) {
        $score += 25;
        $signals[] = 'zmiana środowiska';
    }
    if (($previous['networkHash'] ?? '') !== ($current['networkHash'] ?? '')) {
        $score += 15;
        $signals[] = 'zmiana sieci';
    }
    if (($previous['locationBucket'] ?? null) !== null && ($current['locationBucket'] ?? null) !== null
        && ($previous['locationBucket'] ?? null) !== ($current['locationBucket'] ?? null)) {
        $score += 10;
        $signals[] = 'zmiana przybliżonego obszaru';
    }
    return [
        'score' => min(100, $score),
        'level' => $score >= 50 ? 'high' : ($score >= 20 ? 'medium' : 'low'),
        'signals' => $signals,
    ];
}

function goethe_new_profile(string $deviceId, string $deviceSecret, array $signals): array
{
    goethe_safe_id($deviceId, 8, 160);
    if (strlen($deviceSecret) < 24 || strlen($deviceSecret) > 256) {
        throw new InvalidArgumentException('Nieprawidłowy sekret urządzenia.');
    }
    $profileId = 'p_' . goethe_base64url_encode(random_bytes(18));
    $observation = goethe_device_observation($signals);
    $now = goethe_iso_now();
    $profile = [
        'id' => $profileId,
        'schemaVersion' => 1,
        'createdAt' => $now,
        'updatedAt' => $now,
        'devices' => [
            $deviceId => array_merge($observation, [
                'id' => $deviceId,
                'secretHash' => hash_hmac('sha256', $deviceSecret, goethe_config()['secret']),
                'createdAt' => $now,
                'lastSeenAt' => $now,
                'revokedAt' => null,
            ]),
        ],
        'passkeys' => [],
        'vault' => ['revision' => 0, 'updatedAt' => null],
    ];
    goethe_save_profile($profile);
    goethe_write_device_index($profileId, $deviceId);
    goethe_set_auth_cookie($profileId, $deviceId);
    return $profile;
}

function goethe_cookie_signature(string $payload): string
{
    return goethe_base64url_encode(hash_hmac('sha256', $payload, goethe_config()['secret'], true));
}

function goethe_set_auth_cookie(string $profileId, string $deviceId): void
{
    $config = goethe_config();
    $payload = goethe_base64url_encode(json_encode([
        'p' => $profileId,
        'd' => $deviceId,
        'e' => time() + $config['cookie_lifetime'],
        'n' => goethe_base64url_encode(random_bytes(8)),
    ], JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR));
    $value = $payload . '.' . goethe_cookie_signature($payload);
    setcookie($config['cookie_name'], $value, [
        'expires' => time() + $config['cookie_lifetime'],
        'path' => '/',
        'domain' => '',
        'secure' => $config['cookie_secure'],
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
    $_COOKIE[$config['cookie_name']] = $value;
}

function goethe_clear_auth_cookie(): void
{
    $config = goethe_config();
    setcookie($config['cookie_name'], '', [
        'expires' => time() - 3600,
        'path' => '/',
        'domain' => '',
        'secure' => $config['cookie_secure'],
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
    unset($_COOKIE[$config['cookie_name']]);
}

function goethe_parse_auth_cookie(): ?array
{
    $config = goethe_config();
    $value = (string) ($_COOKIE[$config['cookie_name']] ?? '');
    if ($value === '' || !str_contains($value, '.')) {
        return null;
    }
    [$payload, $signature] = explode('.', $value, 2);
    if (!hash_equals(goethe_cookie_signature($payload), $signature)) {
        return null;
    }
    try {
        $data = json_decode(goethe_base64url_decode($payload), true, 16, JSON_THROW_ON_ERROR);
    } catch (Throwable) {
        return null;
    }
    if (!is_array($data) || (int) ($data['e'] ?? 0) < time()) {
        return null;
    }
    return $data;
}

function goethe_authenticate(array $device, bool $required = true): ?array
{
    $cookie = goethe_parse_auth_cookie();
    $deviceId = (string) ($device['id'] ?? '');
    $deviceSecret = (string) ($device['secret'] ?? '');
    if ($deviceId === '' || $deviceSecret === '') {
        if ($required) {
            goethe_error('Urządzenie nie jest połączone z anonimowym profilem.', 401, 'not_authenticated');
        }
        return null;
    }

    $profileId = null;
    if ($cookie && hash_equals((string) ($cookie['d'] ?? ''), $deviceId)) {
        $profileId = (string) ($cookie['p'] ?? '');
    } else {
        $index = goethe_read_device_index($deviceId);
        if ($index && hash_equals((string) ($index['deviceId'] ?? ''), $deviceId)) {
            $profileId = (string) ($index['profileId'] ?? '');
        }
    }

    if (!$profileId) {
        if ($required) {
            goethe_error('Nie znaleziono anonimowego profilu tego urządzenia.', 401, 'not_authenticated');
        }
        return null;
    }
    $profile = goethe_load_profile($profileId);
    $record = $profile['devices'][$deviceId] ?? null;
    if (!$profile || !is_array($record) || ($record['revokedAt'] ?? null) !== null) {
        if ($required) {
            goethe_error('Dostęp urządzenia został odwołany lub profil nie istnieje.', 401, 'device_revoked');
        }
        return null;
    }
    $secretHash = hash_hmac('sha256', $deviceSecret, goethe_config()['secret']);
    if (!hash_equals((string) ($record['secretHash'] ?? ''), $secretHash)) {
        if ($required) {
            goethe_error('Brakuje lokalnego sekretu urządzenia.', 401, 'device_secret_failed');
        }
        return null;
    }
    goethe_write_device_index($profileId, $deviceId);
    goethe_set_auth_cookie($profileId, $deviceId);
    return ['profile' => $profile, 'profileId' => $profileId, 'deviceId' => $deviceId];
}

function goethe_touch_device(array $auth, array $signals): array
{
    return goethe_with_profile_lock($auth['profileId'], function () use ($auth, $signals): array {
        $profile = goethe_load_profile($auth['profileId']);
        if (!$profile) {
            throw new RuntimeException('Profil zniknął podczas aktualizacji.');
        }
        $previous = $profile['devices'][$auth['deviceId']] ?? null;
        $observation = goethe_device_observation($signals);
        $risk = goethe_risk_score($previous, $observation);
        $profile['devices'][$auth['deviceId']] = array_merge($previous ?? [], $observation, [
            'id' => $auth['deviceId'],
            'lastSeenAt' => goethe_iso_now(),
        ]);
        goethe_save_profile($profile);
        return ['profile' => $profile, 'risk' => $risk];
    });
}

function goethe_attach_device(string $profileId, string $deviceId, string $deviceSecret, array $signals): array
{
    goethe_safe_id($deviceId, 8, 160);
    if (strlen($deviceSecret) < 24 || strlen($deviceSecret) > 256) {
        throw new InvalidArgumentException('Nieprawidłowy sekret urządzenia.');
    }
    return goethe_with_profile_lock($profileId, function () use ($profileId, $deviceId, $deviceSecret, $signals): array {
        $profile = goethe_load_profile($profileId);
        if (!$profile) {
            throw new RuntimeException('Profil nie istnieje.');
        }
        $now = goethe_iso_now();
        $previous = $profile['devices'][$deviceId] ?? null;
        $observation = goethe_device_observation($signals);
        $risk = goethe_risk_score($previous, $observation);
        $profile['devices'][$deviceId] = array_merge($previous ?? [], $observation, [
            'id' => $deviceId,
            'secretHash' => hash_hmac('sha256', $deviceSecret, goethe_config()['secret']),
            'createdAt' => $previous['createdAt'] ?? $now,
            'lastSeenAt' => $now,
            'revokedAt' => null,
        ]);
        goethe_save_profile($profile);
        goethe_write_device_index($profileId, $deviceId);
        goethe_set_auth_cookie($profileId, $deviceId);
        return ['profile' => $profile, 'risk' => $risk];
    });
}

function goethe_save_vault(string $profileId, array $state, int $expectedRevision): array
{
    $config = goethe_config();
    $json = json_encode($state, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    if (strlen($json) > $config['max_state_bytes']) {
        goethe_error('Stan aplikacji przekracza limit sejfu.', 413, 'state_too_large');
    }
    return goethe_with_profile_lock($profileId, function () use ($profileId, $json, $expectedRevision): array {
        $profile = goethe_load_profile($profileId);
        if (!$profile) {
            throw new RuntimeException('Profil nie istnieje.');
        }
        $currentRevision = (int) ($profile['vault']['revision'] ?? 0);
        if ($expectedRevision !== $currentRevision) {
            goethe_error('Na serwerze istnieje inna rewizja stanu.', 409, 'revision_conflict', ['revision' => $currentRevision]);
        }
        $revision = $currentRevision + 1;
        $updatedAt = goethe_iso_now();
        $encrypted = goethe_encrypt($json, 'profile:' . $profileId . ':vault:v1');
        $record = array_merge($encrypted, [
            'schemaVersion' => 1,
            'revision' => $revision,
            'updatedAt' => $updatedAt,
            'plaintextSha256' => hash('sha256', $json),
        ]);
        goethe_atomic_write_json(goethe_vault_path($profileId), $record);
        $profile['vault'] = ['revision' => $revision, 'updatedAt' => $updatedAt];
        goethe_save_profile($profile);
        return ['revision' => $revision, 'updatedAt' => $updatedAt];
    });
}

function goethe_load_vault(string $profileId): array
{
    $profile = goethe_load_profile($profileId);
    if (!$profile) {
        throw new RuntimeException('Profil nie istnieje.');
    }
    $record = goethe_read_json_file(goethe_vault_path($profileId));
    if (!$record) {
        return ['state' => null, 'revision' => 0, 'updatedAt' => null];
    }
    $plaintext = goethe_decrypt($record, 'profile:' . $profileId . ':vault:v1');
    if (!hash_equals((string) ($record['plaintextSha256'] ?? ''), hash('sha256', $plaintext))) {
        throw new RuntimeException('Suma kontrolna sejfu jest nieprawidłowa.');
    }
    $state = json_decode($plaintext, true, 256, JSON_THROW_ON_ERROR);
    if (!is_array($state)) {
        throw new RuntimeException('Stan w sejfie ma nieprawidłowy format.');
    }
    return [
        'state' => $state,
        'revision' => (int) ($record['revision'] ?? 0),
        'updatedAt' => $record['updatedAt'] ?? null,
    ];
}

function goethe_profile_is_empty(array $profile): bool
{
    return (int) ($profile['vault']['revision'] ?? 0) === 0 && count($profile['passkeys'] ?? []) === 0;
}

function goethe_delete_profile_files(string $profileId): void
{
    $profile = goethe_load_profile($profileId);
    if ($profile) {
        foreach ($profile['devices'] ?? [] as $device) {
            if (is_array($device) && isset($device['id'])) {
                @unlink(goethe_device_index_path((string) $device['id']));
            }
        }
        foreach ($profile['passkeys'] ?? [] as $passkey) {
            $credentialId = (string) ($passkey['credentialId'] ?? '');
            if ($credentialId !== '') {
                @unlink(goethe_credential_path($credentialId));
            }
        }
    }
    @unlink(goethe_vault_path($profileId));
    @unlink(goethe_profile_path($profileId));
    @unlink(goethe_config()['data_dir'] . '/locks/' . hash('sha256', $profileId) . '.lock');
}
