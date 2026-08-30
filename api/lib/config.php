<?php
declare(strict_types=1);

function goethe_project_root(): string
{
    return dirname(__DIR__, 2);
}

function goethe_is_https(): bool
{
    return (!empty($_SERVER['HTTPS']) && strtolower((string) $_SERVER['HTTPS']) !== 'off')
        || strtolower((string) ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https';
}

function goethe_normalize_host(string $host): string
{
    $host = strtolower(trim($host));
    $host = preg_replace('/:\d+$/', '', $host) ?: $host;
    return preg_replace('/[^a-z0-9.\-]/', '', $host) ?: 'localhost';
}

function goethe_data_dir(): string
{
    static $directory = null;
    if ($directory !== null) {
        return $directory;
    }

    $env = trim((string) getenv('GOETHE_DATA_DIR'));
    $projectRoot = goethe_project_root();
    $parentPrivate = dirname($projectRoot) . DIRECTORY_SEPARATOR . 'private' . DIRECTORY_SEPARATOR . 'goethe';
    $fallback = $projectRoot . DIRECTORY_SEPARATOR . 'private-data';
    $candidates = $env !== '' ? [$env] : [$parentPrivate, $fallback];

    foreach ($candidates as $candidate) {
        if (!is_dir($candidate) && !@mkdir($candidate, 0700, true) && !is_dir($candidate)) {
            continue;
        }
        if (is_writable($candidate)) {
            $directory = rtrim($candidate, DIRECTORY_SEPARATOR);
            break;
        }
    }

    if ($directory === null) {
        throw new RuntimeException('Brak zapisywalnego katalogu danych. Ustaw GOETHE_DATA_DIR albo prawa do katalogu private.');
    }

    foreach (['profiles', 'vaults', 'credentials', 'devices', 'locks', 'rate', 'audit'] as $subdirectory) {
        $path = $directory . DIRECTORY_SEPARATOR . $subdirectory;
        if (!is_dir($path) && !@mkdir($path, 0700, true) && !is_dir($path)) {
            throw new RuntimeException('Nie można utworzyć katalogu danych: ' . $subdirectory);
        }
    }

    $deny = $directory . DIRECTORY_SEPARATOR . '.htaccess';
    if (!is_file($deny)) {
        @file_put_contents($deny, "Require all denied\nDeny from all\nOptions -Indexes\n");
    }
    return $directory;
}

function goethe_secret(): string
{
    static $secret = null;
    if ($secret !== null) {
        return $secret;
    }
    $env = trim((string) getenv('GOETHE_APP_SECRET'));
    if ($env !== '') {
        $decoded = base64_decode($env, true);
        $secret = $decoded !== false && strlen($decoded) >= 32 ? substr($decoded, 0, 32) : hash('sha256', $env, true);
        return $secret;
    }
    $path = goethe_data_dir() . DIRECTORY_SEPARATOR . 'app-secret.key';
    if (is_file($path)) {
        $raw = file_get_contents($path);
        if ($raw !== false && strlen($raw) >= 32) {
            $secret = substr($raw, 0, 32);
            return $secret;
        }
    }
    $secret = random_bytes(32);
    if (@file_put_contents($path, $secret, LOCK_EX) === false) {
        throw new RuntimeException('Nie można zapisać sekretu instalacji.');
    }
    @chmod($path, 0600);
    return $secret;
}

function goethe_config(): array
{
    static $config = null;
    if ($config !== null) {
        return $config;
    }
    $host = goethe_normalize_host((string) ($_SERVER['HTTP_HOST'] ?? 'localhost'));
    $rpEnv = goethe_normalize_host((string) getenv('GOETHE_RP_ID'));
    $rpId = getenv('GOETHE_RP_ID') !== false && trim((string) getenv('GOETHE_RP_ID')) !== ''
        ? $rpEnv
        : (($host === 'www.goethe.pl' || str_ends_with($host, '.goethe.pl')) ? 'goethe.pl' : $host);
    $scheme = goethe_is_https() ? 'https' : 'http';
    $currentOrigin = $scheme . '://' . $host . ((isset($_SERVER['SERVER_PORT']) && !in_array((int) $_SERVER['SERVER_PORT'], [80, 443], true)) ? ':' . (int) $_SERVER['SERVER_PORT'] : '');
    $originEnv = trim((string) getenv('GOETHE_ORIGINS'));
    $origins = $originEnv !== ''
        ? array_values(array_filter(array_map('trim', explode(',', $originEnv))))
        : array_values(array_unique([$currentOrigin, 'https://goethe.pl', 'https://www.goethe.pl']));

    $config = [
        'app_version' => '4.1.0',
        'data_dir' => goethe_data_dir(),
        'secret' => goethe_secret(),
        'rp_id' => $rpId,
        'rp_name' => 'goethe.pl',
        'origins' => $origins,
        'current_origin' => $currentOrigin,
        'cookie_name' => 'goethe_device_v1',
        'cookie_secure' => goethe_is_https(),
        'cookie_lifetime' => 60 * 60 * 24 * 400,
        'max_state_bytes' => 2_000_000,
        'rate_limit_per_minute' => 180,
        'challenge_ttl' => 180,
        'profile_retention_days' => 400,
    ];
    return $config;
}
