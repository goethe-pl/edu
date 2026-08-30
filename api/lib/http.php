<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';

function goethe_base64url_encode(string $value): string
{
    return rtrim(strtr(base64_encode($value), '+/', '-_'), '=');
}

function goethe_base64url_decode(string $value): string
{
    $normalized = strtr($value, '-_', '+/');
    $padding = strlen($normalized) % 4;
    if ($padding !== 0) {
        $normalized .= str_repeat('=', 4 - $padding);
    }
    $decoded = base64_decode($normalized, true);
    if ($decoded === false) {
        throw new InvalidArgumentException('Nieprawidłowe kodowanie base64url.');
    }
    return $decoded;
}

function goethe_json_response(array $data, int $status = 200): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=UTF-8');
    header('Cache-Control: no-store, max-age=0');
    header('X-Content-Type-Options: nosniff');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

function goethe_error(string $message, int $status = 400, string $code = 'bad_request', array $extra = []): never
{
    goethe_json_response(array_merge(['ok' => false, 'error' => $message, 'code' => $code], $extra), $status);
}

function goethe_request_body(): array
{
    $raw = file_get_contents('php://input');
    if ($raw === false || trim($raw) === '') {
        return [];
    }
    if (strlen($raw) > 2_500_000) {
        goethe_error('Żądanie jest zbyt duże.', 413, 'payload_too_large');
    }
    try {
        $data = json_decode($raw, true, 256, JSON_THROW_ON_ERROR);
    } catch (JsonException) {
        goethe_error('Nieprawidłowy dokument JSON.', 400, 'invalid_json');
    }
    if (!is_array($data)) {
        goethe_error('Treść żądania musi być obiektem JSON.', 400, 'invalid_json_shape');
    }
    return $data;
}

function goethe_header(string $name): ?string
{
    $key = 'HTTP_' . strtoupper(str_replace('-', '_', $name));
    if (isset($_SERVER[$key])) {
        return trim((string) $_SERVER[$key]);
    }
    return null;
}

function goethe_start_session(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }
    $config = goethe_config();
    session_name('goethe_challenge_v1');
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => '/',
        'domain' => '',
        'secure' => $config['cookie_secure'],
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
    session_start();
    if (!isset($_SESSION['goethe_csrf'])) {
        $_SESSION['goethe_csrf'] = goethe_base64url_encode(random_bytes(24));
    }
}

function goethe_csrf_token(): string
{
    goethe_start_session();
    return (string) $_SESSION['goethe_csrf'];
}

function goethe_verify_csrf(): void
{
    goethe_start_session();
    $provided = goethe_header('X-CSRF-Token') ?? '';
    if ($provided === '' || !hash_equals((string) $_SESSION['goethe_csrf'], $provided)) {
        goethe_error('Sesja ochronna wygasła. Odśwież stronę i spróbuj ponownie.', 403, 'csrf_failed');
    }
}

function goethe_verify_origin(): void
{
    if ((string) getenv('GOETHE_TEST_MODE') === '1' || PHP_SAPI === 'cli') {
        return;
    }
    $config = goethe_config();
    $origin = trim((string) ($_SERVER['HTTP_ORIGIN'] ?? ''));
    if ($origin !== '') {
        if (!in_array(rtrim($origin, '/'), array_map(static fn(string $value): string => rtrim($value, '/'), $config['origins']), true)) {
            goethe_error('Niedozwolone pochodzenie żądania.', 403, 'origin_failed');
        }
        return;
    }
    $referer = trim((string) ($_SERVER['HTTP_REFERER'] ?? ''));
    if ($referer !== '') {
        foreach ($config['origins'] as $allowed) {
            if (str_starts_with($referer, rtrim($allowed, '/') . '/')) {
                return;
            }
        }
        goethe_error('Niedozwolone źródło żądania.', 403, 'referer_failed');
    }
}

function goethe_client_ip(): string
{
    $ip = trim((string) ($_SERVER['REMOTE_ADDR'] ?? '0.0.0.0'));
    return filter_var($ip, FILTER_VALIDATE_IP) ? $ip : '0.0.0.0';
}

function goethe_ip_prefix(string $ip): string
{
    if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
        $parts = explode('.', $ip);
        return implode('.', array_slice($parts, 0, 3));
    }
    if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6)) {
        $packed = inet_pton($ip);
        return $packed === false ? 'ipv6' : bin2hex(substr($packed, 0, 6));
    }
    return 'unknown';
}

function goethe_masked_network_hint(string $ip): string
{
    if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
        $parts = explode('.', $ip);
        return sprintf('%s.%s.%s.xxx', $parts[0], $parts[1], $parts[2]);
    }
    if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6)) {
        $parts = explode(':', $ip);
        return implode(':', array_slice($parts, 0, 3)) . ':…';
    }
    return 'sieć nierozpoznana';
}

function goethe_rate_limit(string $scope): void
{
    $config = goethe_config();
    $minute = (int) floor(time() / 60);
    $identity = hash_hmac('sha256', $scope . '|' . goethe_ip_prefix(goethe_client_ip()), $config['secret']);
    $path = $config['data_dir'] . '/rate/' . substr($identity, 0, 40) . '.json';
    $handle = @fopen($path, 'c+');
    if ($handle === false) {
        return;
    }
    try {
        if (!flock($handle, LOCK_EX)) {
            return;
        }
        $raw = stream_get_contents($handle);
        $record = $raw ? json_decode($raw, true) : null;
        if (!is_array($record) || (int) ($record['minute'] ?? -1) !== $minute) {
            $record = ['minute' => $minute, 'count' => 0];
        }
        $record['count'] = (int) $record['count'] + 1;
        if ($record['count'] > $config['rate_limit_per_minute']) {
            goethe_error('Zbyt wiele żądań. Spróbuj ponownie za chwilę.', 429, 'rate_limited');
        }
        rewind($handle);
        ftruncate($handle, 0);
        fwrite($handle, json_encode($record));
        fflush($handle);
    } finally {
        flock($handle, LOCK_UN);
        fclose($handle);
    }
}

function goethe_iso_now(): string
{
    return gmdate('c');
}

function goethe_date_label(?string $iso): string
{
    if (!$iso) {
        return 'brak danych';
    }
    $timestamp = strtotime($iso);
    return $timestamp ? gmdate('Y-m-d H:i', $timestamp) . ' UTC' : 'brak danych';
}
