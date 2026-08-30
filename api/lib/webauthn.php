<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/http.php';
require_once __DIR__ . '/storage.php';
require_once __DIR__ . '/cbor.php';

function goethe_der_length(int $length): string
{
    if ($length < 128) {
        return chr($length);
    }
    $bytes = '';
    while ($length > 0) {
        $bytes = chr($length & 0xff) . $bytes;
        $length >>= 8;
    }
    return chr(0x80 | strlen($bytes)) . $bytes;
}

function goethe_der(int $tag, string $content): string
{
    return chr($tag) . goethe_der_length(strlen($content)) . $content;
}

function goethe_der_integer(string $bytes): string
{
    $bytes = ltrim($bytes, "\x00");
    if ($bytes === '') {
        $bytes = "\x00";
    }
    if ((ord($bytes[0]) & 0x80) !== 0) {
        $bytes = "\x00" . $bytes;
    }
    return goethe_der(0x02, $bytes);
}

function goethe_pem_public_key_from_cose(array $cose): array
{
    $kty = (int) ($cose[1] ?? 0);
    $alg = (int) ($cose[3] ?? 0);
    if ($kty === 2 && $alg === -7) {
        $curve = (int) ($cose[-1] ?? 0);
        $x = $cose[-2] ?? null;
        $y = $cose[-3] ?? null;
        if ($curve !== 1 || !is_string($x) || !is_string($y) || strlen($x) !== 32 || strlen($y) !== 32) {
            throw new RuntimeException('Nieobsługiwany klucz EC w poświadczeniu.');
        }
        $oidEcPublicKey = hex2bin('06072A8648CE3D0201');
        $oidPrime256v1 = hex2bin('06082A8648CE3D030107');
        $algorithm = goethe_der(0x30, $oidEcPublicKey . $oidPrime256v1);
        $point = "\x04" . $x . $y;
        $spki = goethe_der(0x30, $algorithm . goethe_der(0x03, "\x00" . $point));
        return [
            'pem' => "-----BEGIN PUBLIC KEY-----\n" . chunk_split(base64_encode($spki), 64, "\n") . "-----END PUBLIC KEY-----\n",
            'alg' => -7,
            'kty' => 'EC2',
        ];
    }
    if ($kty === 3 && $alg === -257) {
        $modulus = $cose[-1] ?? null;
        $exponent = $cose[-2] ?? null;
        if (!is_string($modulus) || !is_string($exponent)) {
            throw new RuntimeException('Nieprawidłowy klucz RSA w poświadczeniu.');
        }
        $rsaPublicKey = goethe_der(0x30, goethe_der_integer($modulus) . goethe_der_integer($exponent));
        $oidRsaEncryption = hex2bin('06092A864886F70D010101');
        $algorithm = goethe_der(0x30, $oidRsaEncryption . "\x05\x00");
        $spki = goethe_der(0x30, $algorithm . goethe_der(0x03, "\x00" . $rsaPublicKey));
        return [
            'pem' => "-----BEGIN PUBLIC KEY-----\n" . chunk_split(base64_encode($spki), 64, "\n") . "-----END PUBLIC KEY-----\n",
            'alg' => -257,
            'kty' => 'RSA',
        ];
    }
    throw new RuntimeException('Autentykator zwrócił nieobsługiwany algorytm. Obsługiwane są ES256 i RS256.');
}

function goethe_webauthn_challenge(string $operation, ?string $profileId = null): string
{
    goethe_start_session();
    $challenge = goethe_base64url_encode(random_bytes(32));
    $_SESSION['goethe_webauthn'] = [
        'operation' => $operation,
        'challenge' => $challenge,
        'profileId' => $profileId,
        'expiresAt' => time() + goethe_config()['challenge_ttl'],
    ];
    return $challenge;
}

function goethe_webauthn_take_challenge(string $operation): array
{
    goethe_start_session();
    $record = $_SESSION['goethe_webauthn'] ?? null;
    unset($_SESSION['goethe_webauthn']);
    if (!is_array($record) || ($record['operation'] ?? '') !== $operation || (int) ($record['expiresAt'] ?? 0) < time()) {
        throw new RuntimeException('Wyzwanie WebAuthn wygasło. Rozpocznij operację ponownie.');
    }
    return $record;
}

function goethe_webauthn_validate_client_data(string $encoded, string $expectedType, string $challenge): array
{
    $raw = goethe_base64url_decode($encoded);
    $client = json_decode($raw, true, 32, JSON_THROW_ON_ERROR);
    if (!is_array($client) || ($client['type'] ?? '') !== $expectedType) {
        throw new RuntimeException('Nieprawidłowy typ danych WebAuthn.');
    }
    $clientChallenge = rtrim((string) ($client['challenge'] ?? ''), '=');
    if (!hash_equals(rtrim($challenge, '='), $clientChallenge)) {
        throw new RuntimeException('Wyzwanie WebAuthn nie pasuje.');
    }
    $origin = rtrim((string) ($client['origin'] ?? ''), '/');
    $allowed = array_map(static fn(string $value): string => rtrim($value, '/'), goethe_config()['origins']);
    if (!in_array($origin, $allowed, true)) {
        throw new RuntimeException('Pochodzenie WebAuthn nie jest dozwolone.');
    }
    if (($client['crossOrigin'] ?? false) === true) {
        throw new RuntimeException('Poświadczenie cross-origin nie jest akceptowane.');
    }
    return ['raw' => $raw, 'json' => $client];
}

function goethe_parse_authenticator_data(string $authData, bool $expectAttested): array
{
    if (strlen($authData) < 37) {
        throw new RuntimeException('Dane autentykatora są zbyt krótkie.');
    }
    $rpIdHash = substr($authData, 0, 32);
    $expectedRpHash = hash('sha256', goethe_config()['rp_id'], true);
    if (!hash_equals($expectedRpHash, $rpIdHash)) {
        throw new RuntimeException('Passkey nie należy do tej domeny.');
    }
    $flags = ord($authData[32]);
    if (($flags & 0x01) === 0) {
        throw new RuntimeException('Autentykator nie potwierdził obecności użytkownika.');
    }
    $signCount = unpack('Ncount', substr($authData, 33, 4))['count'];
    $result = [
        'flags' => $flags,
        'userPresent' => true,
        'userVerified' => ($flags & 0x04) !== 0,
        'signCount' => (int) $signCount,
        'rpIdHash' => $rpIdHash,
    ];
    if (!$expectAttested) {
        return $result;
    }
    if (($flags & 0x40) === 0) {
        throw new RuntimeException('Brakuje danych nowego poświadczenia.');
    }
    if (strlen($authData) < 55) {
        throw new RuntimeException('Dane rejestracji są niepełne.');
    }
    $offset = 37;
    $aaguid = substr($authData, $offset, 16);
    $offset += 16;
    $credentialLength = unpack('nlength', substr($authData, $offset, 2))['length'];
    $offset += 2;
    if ($credentialLength < 1 || $offset + $credentialLength > strlen($authData)) {
        throw new RuntimeException('Nieprawidłowa długość identyfikatora poświadczenia.');
    }
    $credentialId = substr($authData, $offset, $credentialLength);
    $offset += $credentialLength;
    $coseBytes = substr($authData, $offset);
    $consumed = 0;
    $cose = goethe_cbor_decode($coseBytes, $consumed);
    if (!is_array($cose) || $consumed < 1) {
        throw new RuntimeException('Nie można odczytać klucza publicznego COSE.');
    }
    return array_merge($result, [
        'aaguid' => bin2hex($aaguid),
        'credentialIdRaw' => $credentialId,
        'credentialId' => goethe_base64url_encode($credentialId),
        'cose' => $cose,
        'coseRaw' => substr($coseBytes, 0, $consumed),
    ]);
}

function goethe_webauthn_registration_options(array $profile): array
{
    $challenge = goethe_webauthn_challenge('register', (string) $profile['id']);
    $exclude = [];
    foreach ($profile['passkeys'] ?? [] as $passkey) {
        if (!isset($passkey['credentialId'])) {
            continue;
        }
        $exclude[] = [
            'type' => 'public-key',
            'id' => $passkey['credentialId'],
            'transports' => $passkey['transports'] ?? [],
        ];
    }
    return [
        'challenge' => $challenge,
        'rp' => ['name' => goethe_config()['rp_name'], 'id' => goethe_config()['rp_id']],
        'user' => [
            'id' => goethe_base64url_encode(hash('sha256', 'goethe-user:' . $profile['id'], true)),
            'name' => 'anon-' . substr(hash('sha256', (string) $profile['id']), 0, 10),
            'displayName' => 'Anonimowy uczeń goethe.pl',
        ],
        'pubKeyCredParams' => [
            ['type' => 'public-key', 'alg' => -7],
            ['type' => 'public-key', 'alg' => -257],
        ],
        'timeout' => 90_000,
        'attestation' => 'none',
        'authenticatorSelection' => [
            'residentKey' => 'required',
            'requireResidentKey' => true,
            'userVerification' => 'preferred',
        ],
        'excludeCredentials' => $exclude,
        'extensions' => ['credProps' => true],
    ];
}

function goethe_webauthn_finish_registration(string $profileId, array $credential, string $label): array
{
    $challenge = goethe_webauthn_take_challenge('register');
    if (!hash_equals((string) ($challenge['profileId'] ?? ''), $profileId)) {
        throw new RuntimeException('Profil rejestracji nie pasuje do wyzwania.');
    }
    $response = $credential['response'] ?? null;
    if (!is_array($response)) {
        throw new RuntimeException('Brakuje odpowiedzi rejestracyjnej WebAuthn.');
    }
    goethe_webauthn_validate_client_data((string) ($response['clientDataJSON'] ?? ''), 'webauthn.create', (string) $challenge['challenge']);
    $attestationRaw = goethe_base64url_decode((string) ($response['attestationObject'] ?? ''));
    $attestation = goethe_cbor_decode($attestationRaw);
    if (!is_array($attestation) || !is_string($attestation['authData'] ?? null)) {
        throw new RuntimeException('Nieprawidłowy obiekt attestation.');
    }
    $authData = goethe_parse_authenticator_data($attestation['authData'], true);
    $rawId = goethe_base64url_decode((string) ($credential['rawId'] ?? ''));
    if (!hash_equals($rawId, $authData['credentialIdRaw'])) {
        throw new RuntimeException('Identyfikator poświadczenia nie pasuje do authData.');
    }
    $publicKey = goethe_pem_public_key_from_cose($authData['cose']);
    if (is_file(goethe_credential_path($authData['credentialId']))) {
        throw new RuntimeException('Ten passkey jest już zarejestrowany.');
    }
    $record = [
        'credentialId' => $authData['credentialId'],
        'profileId' => $profileId,
        'publicKeyPem' => $publicKey['pem'],
        'alg' => $publicKey['alg'],
        'kty' => $publicKey['kty'],
        'signCount' => $authData['signCount'],
        'aaguid' => $authData['aaguid'],
        'transports' => array_values(array_filter((array) ($response['transports'] ?? []), 'is_string')),
        'label' => function_exists('mb_substr') ? mb_substr(trim($label) ?: 'Passkey', 0, 80) : substr(trim($label) ?: 'Passkey', 0, 80),
        'createdAt' => goethe_iso_now(),
        'lastUsedAt' => null,
        'counterAnomalyAt' => null,
    ];
    goethe_with_profile_lock($profileId, function () use ($profileId, $record): void {
        $profile = goethe_load_profile($profileId);
        if (!$profile) {
            throw new RuntimeException('Profil nie istnieje.');
        }
        $profile['passkeys'][] = $record;
        goethe_save_profile($profile);
        goethe_atomic_write_json(goethe_credential_path($record['credentialId']), [
            'credentialId' => $record['credentialId'],
            'profileId' => $profileId,
        ]);
    });
    return [
        'credentialId' => $record['credentialId'],
        'label' => $record['label'],
        'userVerified' => $authData['userVerified'],
    ];
}

function goethe_webauthn_authentication_options(): array
{
    return [
        'challenge' => goethe_webauthn_challenge('authenticate'),
        'rpId' => goethe_config()['rp_id'],
        'timeout' => 90_000,
        'userVerification' => 'preferred',
    ];
}

function goethe_find_passkey_index(array $profile, string $credentialId): int
{
    foreach ($profile['passkeys'] ?? [] as $index => $passkey) {
        if (hash_equals((string) ($passkey['credentialId'] ?? ''), $credentialId)) {
            return (int) $index;
        }
    }
    return -1;
}

function goethe_webauthn_finish_authentication(array $credential, string $deviceId, string $deviceSecret, array $signals): array
{
    $challenge = goethe_webauthn_take_challenge('authenticate');
    $response = $credential['response'] ?? null;
    if (!is_array($response)) {
        throw new RuntimeException('Brakuje odpowiedzi uwierzytelniającej WebAuthn.');
    }
    $clientData = goethe_webauthn_validate_client_data((string) ($response['clientDataJSON'] ?? ''), 'webauthn.get', (string) $challenge['challenge']);
    $credentialId = goethe_base64url_encode(goethe_base64url_decode((string) ($credential['rawId'] ?? $credential['id'] ?? '')));
    $indexRecord = goethe_read_json_file(goethe_credential_path($credentialId));
    if (!$indexRecord || !hash_equals((string) ($indexRecord['credentialId'] ?? ''), $credentialId)) {
        throw new RuntimeException('Nie znaleziono tego passkey dla goethe.pl.');
    }
    $profileId = (string) ($indexRecord['profileId'] ?? '');
    $profile = goethe_load_profile($profileId);
    if (!$profile) {
        throw new RuntimeException('Profil przypisany do passkey nie istnieje.');
    }
    $passkeyIndex = goethe_find_passkey_index($profile, $credentialId);
    if ($passkeyIndex < 0) {
        throw new RuntimeException('Passkey nie należy już do tego profilu.');
    }
    $passkey = $profile['passkeys'][$passkeyIndex];
    $authDataRaw = goethe_base64url_decode((string) ($response['authenticatorData'] ?? ''));
    $authData = goethe_parse_authenticator_data($authDataRaw, false);
    $signature = goethe_base64url_decode((string) ($response['signature'] ?? ''));
    $signedData = $authDataRaw . hash('sha256', $clientData['raw'], true);
    $algorithm = (int) ($passkey['alg'] ?? 0);
    if (!in_array($algorithm, [-7, -257], true)) {
        throw new RuntimeException('Nieobsługiwany algorytm zapisanego passkey.');
    }
    $verified = openssl_verify($signedData, $signature, (string) $passkey['publicKeyPem'], OPENSSL_ALGO_SHA256);
    if ($verified !== 1) {
        throw new RuntimeException('Podpis passkey jest nieprawidłowy.');
    }
    $userHandle = (string) ($response['userHandle'] ?? '');
    if ($userHandle !== '') {
        $expectedHandle = hash('sha256', 'goethe-user:' . $profileId, true);
        if (!hash_equals($expectedHandle, goethe_base64url_decode($userHandle))) {
            throw new RuntimeException('Uchwyt użytkownika passkey nie pasuje do profilu.');
        }
    }
    $storedCount = (int) ($passkey['signCount'] ?? 0);
    $newCount = (int) $authData['signCount'];
    $counterAnomaly = $storedCount > 0 && $newCount > 0 && $newCount <= $storedCount;

    goethe_with_profile_lock($profileId, function () use ($profileId, $passkeyIndex, $newCount, $counterAnomaly): void {
        $latest = goethe_load_profile($profileId);
        if (!$latest || !isset($latest['passkeys'][$passkeyIndex])) {
            throw new RuntimeException('Passkey został usunięty w trakcie operacji.');
        }
        $latest['passkeys'][$passkeyIndex]['signCount'] = max((int) ($latest['passkeys'][$passkeyIndex]['signCount'] ?? 0), $newCount);
        $latest['passkeys'][$passkeyIndex]['lastUsedAt'] = goethe_iso_now();
        if ($counterAnomaly) {
            $latest['passkeys'][$passkeyIndex]['counterAnomalyAt'] = goethe_iso_now();
        }
        goethe_save_profile($latest);
    });

    $attached = goethe_attach_device($profileId, $deviceId, $deviceSecret, $signals);
    $currentProfile = $attached['profile'];
    return [
        'profileId' => $profileId,
        'profile' => $currentProfile,
        'risk' => array_merge($attached['risk'], ['counterAnomaly' => $counterAnomaly]),
        'userVerified' => $authData['userVerified'],
        'revision' => (int) ($currentProfile['vault']['revision'] ?? 0),
        'vaultExists' => (int) ($currentProfile['vault']['revision'] ?? 0) > 0,
        'vaultUpdatedAt' => $currentProfile['vault']['updatedAt'] ?? null,
    ];
}
