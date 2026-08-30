<?php
declare(strict_types=1);

require_once __DIR__ . '/lib/http.php';
require_once __DIR__ . '/lib/storage.php';
require_once __DIR__ . '/lib/webauthn.php';

function goethe_ok(array $data = [], int $status = 200): never
{
    goethe_json_response(array_merge(['ok' => true, 'csrf' => goethe_csrf_token()], $data), $status);
}

function goethe_profile_hint(string $profileId): string
{
    return strtoupper(substr(hash('sha256', $profileId), 0, 8));
}

function goethe_public_devices(array $profile, string $currentDeviceId): array
{
    $devices = [];
    foreach ($profile['devices'] ?? [] as $device) {
        if (!is_array($device) || ($device['revokedAt'] ?? null) !== null) {
            continue;
        }
        $devices[] = [
            'id' => (string) ($device['id'] ?? ''),
            'label' => (string) ($device['label'] ?? 'Przeglądarka'),
            'createdAt' => $device['createdAt'] ?? null,
            'lastSeenAt' => $device['lastSeenAt'] ?? null,
            'lastSeenLabel' => goethe_date_label($device['lastSeenAt'] ?? null),
            'networkHint' => (string) ($device['networkHint'] ?? 'sieć ukryta'),
            'hasLocationHint' => isset($device['locationBucket']) && is_array($device['locationBucket']),
            'current' => hash_equals((string) ($device['id'] ?? ''), $currentDeviceId),
        ];
    }
    usort($devices, static fn(array $a, array $b): int => strcmp((string) ($b['lastSeenAt'] ?? ''), (string) ($a['lastSeenAt'] ?? '')));
    return $devices;
}

function goethe_public_passkeys(array $profile): array
{
    return array_map(static function (array $passkey): array {
        return [
            'id' => substr(hash('sha256', (string) ($passkey['credentialId'] ?? '')), 0, 16),
            'label' => (string) ($passkey['label'] ?? 'Passkey'),
            'createdAt' => $passkey['createdAt'] ?? null,
            'createdLabel' => goethe_date_label($passkey['createdAt'] ?? null),
            'lastUsedAt' => $passkey['lastUsedAt'] ?? null,
            'counterAnomaly' => ($passkey['counterAnomalyAt'] ?? null) !== null,
            'transports' => array_values((array) ($passkey['transports'] ?? [])),
        ];
    }, array_values(array_filter((array) ($profile['passkeys'] ?? []), 'is_array')));
}

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
    header('Allow: POST');
    goethe_error('API przyjmuje wyłącznie żądania POST.', 405, 'method_not_allowed');
}

goethe_verify_origin();
goethe_rate_limit('api');
goethe_start_session();

$document = goethe_request_body();
$command = (string) ($document['command'] ?? '');
$payload = is_array($document['payload'] ?? null) ? $document['payload'] : [];
$device = is_array($document['device'] ?? null) ? $document['device'] : [];

$csrfExempt = [
    'goethe://command/identity/bootstrap/v1',
    'goethe://command/passkey/auth/options/v1',
    'goethe://command/passkey/auth/finish/v1',
];
if (!in_array($command, $csrfExempt, true)) {
    goethe_verify_csrf();
}

try {
    switch ($command) {
        case 'goethe://command/identity/bootstrap/v1': {
            $signals = is_array($payload['signals'] ?? null) ? $payload['signals'] : [];
            $auth = goethe_authenticate($device, false);
            $profileCreated = false;
            if ($auth === null) {
                $deviceId = (string) ($device['id'] ?? '');
                $deviceSecret = (string) ($device['secret'] ?? '');
                $profile = goethe_new_profile($deviceId, $deviceSecret, $signals);
                $auth = ['profile' => $profile, 'profileId' => $profile['id'], 'deviceId' => $deviceId];
                $risk = ['score' => 0, 'level' => 'new', 'signals' => []];
                $profileCreated = true;
            } else {
                $touched = goethe_touch_device($auth, $signals);
                $auth['profile'] = $touched['profile'];
                $risk = $touched['risk'];
                goethe_set_auth_cookie($auth['profileId'], $auth['deviceId']);
            }
            $profile = $auth['profile'];
            goethe_ok([
                'authenticated' => true,
                'profileCreated' => $profileCreated,
                'profileHint' => goethe_profile_hint($auth['profileId']),
                'revision' => (int) ($profile['vault']['revision'] ?? 0),
                'vaultExists' => (int) ($profile['vault']['revision'] ?? 0) > 0,
                'vaultUpdatedAt' => $profile['vault']['updatedAt'] ?? null,
                'risk' => $risk,
                'rpId' => goethe_config()['rp_id'],
            ]);
        }

        case 'goethe://command/vault/save/v1': {
            $auth = goethe_authenticate($device);
            $state = $payload['state'] ?? null;
            if (!is_array($state)) {
                goethe_error('Brakuje poprawnego stanu aplikacji.', 400, 'invalid_state');
            }
            $schemaVersion = (int) ($state['meta']['schemaVersion'] ?? 0);
            if ($schemaVersion < 1 || $schemaVersion > 5) {
                goethe_error('Nieobsługiwana wersja schematu stanu.', 400, 'unsupported_state_schema');
            }
            $result = goethe_save_vault($auth['profileId'], $state, (int) ($payload['expectedRevision'] ?? 0));
            goethe_ok($result);
        }

        case 'goethe://query/vault/load/v1': {
            $auth = goethe_authenticate($device);
            goethe_ok(goethe_load_vault($auth['profileId']));
        }

        case 'goethe://command/passkey/register/options/v1': {
            $auth = goethe_authenticate($device);
            goethe_ok(['publicKey' => goethe_webauthn_registration_options($auth['profile'])]);
        }

        case 'goethe://command/passkey/register/finish/v1': {
            $auth = goethe_authenticate($device);
            $credential = is_array($payload['credential'] ?? null) ? $payload['credential'] : [];
            $label = (string) ($payload['label'] ?? 'Passkey');
            $result = goethe_webauthn_finish_registration($auth['profileId'], $credential, $label);
            goethe_ok(['passkey' => $result], 201);
        }

        case 'goethe://command/passkey/auth/options/v1': {
            goethe_ok(['publicKey' => goethe_webauthn_authentication_options()]);
        }

        case 'goethe://command/passkey/auth/finish/v1': {
            $credential = is_array($payload['credential'] ?? null) ? $payload['credential'] : [];
            $signals = is_array($payload['signals'] ?? null) ? $payload['signals'] : [];
            $oldAuth = goethe_authenticate($device, false);
            $result = goethe_webauthn_finish_authentication(
                $credential,
                (string) ($device['id'] ?? ''),
                (string) ($device['secret'] ?? ''),
                $signals,
            );
            if ($oldAuth && !hash_equals($oldAuth['profileId'], $result['profileId']) && goethe_profile_is_empty($oldAuth['profile'])) {
                goethe_delete_profile_files($oldAuth['profileId']);
            }
            session_regenerate_id(true);
            goethe_ok([
                'authenticated' => true,
                'profileCreated' => false,
                'profileHint' => goethe_profile_hint($result['profileId']),
                'revision' => $result['revision'],
                'vaultExists' => $result['vaultExists'],
                'vaultUpdatedAt' => $result['vaultUpdatedAt'],
                'risk' => $result['risk'],
                'userVerified' => $result['userVerified'],
            ]);
        }

        case 'goethe://query/devices/list/v1': {
            $auth = goethe_authenticate($device);
            $profile = goethe_load_profile($auth['profileId']) ?? $auth['profile'];
            goethe_ok([
                'devices' => goethe_public_devices($profile, $auth['deviceId']),
                'passkeys' => goethe_public_passkeys($profile),
            ]);
        }

        case 'goethe://command/device/revoke/v1': {
            $auth = goethe_authenticate($device);
            $target = (string) ($payload['deviceId'] ?? '');
            goethe_safe_id($target, 8, 160);
            if (hash_equals($target, $auth['deviceId'])) {
                goethe_error('Bieżące urządzenie można odłączyć przez usunięcie profilu lub wyczyszczenie danych przeglądarki.', 400, 'cannot_revoke_current');
            }
            goethe_with_profile_lock($auth['profileId'], function () use ($auth, $target): void {
                $profile = goethe_load_profile($auth['profileId']);
                if (!$profile || !isset($profile['devices'][$target])) {
                    goethe_error('Nie znaleziono urządzenia.', 404, 'device_not_found');
                }
                $profile['devices'][$target]['revokedAt'] = goethe_iso_now();
                goethe_save_profile($profile);
                @unlink(goethe_device_index_path($target));
            });
            goethe_ok(['revoked' => true]);
        }

        case 'goethe://command/device/signals/update/v1': {
            $auth = goethe_authenticate($device);
            $signals = is_array($payload['signals'] ?? null) ? $payload['signals'] : [];
            $touched = goethe_touch_device($auth, $signals);
            goethe_ok(['risk' => $touched['risk']]);
        }

        case 'goethe://command/profile/delete/v1': {
            $auth = goethe_authenticate($device);
            if (($payload['confirmation'] ?? '') !== 'USUŃ') {
                goethe_error('Brakuje potwierdzenia usunięcia.', 400, 'confirmation_required');
            }
            goethe_with_profile_lock($auth['profileId'], function () use ($auth): void {
                goethe_delete_profile_files($auth['profileId']);
            });
            goethe_clear_auth_cookie();
            $_SESSION = [];
            session_destroy();
            goethe_ok(['deleted' => true]);
        }

        default:
            goethe_error('Nieznane polecenie API.', 404, 'unknown_command');
    }
} catch (InvalidArgumentException $error) {
    goethe_error($error->getMessage(), 400, 'invalid_argument');
} catch (JsonException $error) {
    goethe_error('Nieprawidłowy dokument danych.', 400, 'invalid_json_data');
} catch (RuntimeException $error) {
    error_log('[goethe] ' . $error->getMessage());
    goethe_error($error->getMessage(), 400, 'operation_failed');
} catch (Throwable $error) {
    error_log('[goethe] Unhandled: ' . $error->getMessage() . "\n" . $error->getTraceAsString());
    goethe_error('Wewnętrzny błąd serwera.', 500, 'internal_error');
}
