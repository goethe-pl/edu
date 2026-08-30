<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/http.php';

function goethe_encrypt(string $plaintext, string $context): array
{
    $key = hash_hkdf('sha256', goethe_config()['secret'], 32, 'goethe-vault-v1', $context);
    if (function_exists('sodium_crypto_aead_xchacha20poly1305_ietf_encrypt')) {
        $nonce = random_bytes(SODIUM_CRYPTO_AEAD_XCHACHA20POLY1305_IETF_NPUBBYTES);
        $ciphertext = sodium_crypto_aead_xchacha20poly1305_ietf_encrypt($plaintext, $context, $nonce, $key);
        return [
            'algorithm' => 'xchacha20-poly1305',
            'nonce' => goethe_base64url_encode($nonce),
            'ciphertext' => goethe_base64url_encode($ciphertext),
        ];
    }
    if (!function_exists('openssl_encrypt')) {
        throw new RuntimeException('Brak obsługi libsodium i OpenSSL potrzebnej do szyfrowania sejfu.');
    }
    $nonce = random_bytes(12);
    $tag = '';
    $ciphertext = openssl_encrypt($plaintext, 'aes-256-gcm', $key, OPENSSL_RAW_DATA, $nonce, $tag, $context, 16);
    if ($ciphertext === false) {
        throw new RuntimeException('Nie udało się zaszyfrować stanu.');
    }
    return [
        'algorithm' => 'aes-256-gcm',
        'nonce' => goethe_base64url_encode($nonce),
        'tag' => goethe_base64url_encode($tag),
        'ciphertext' => goethe_base64url_encode($ciphertext),
    ];
}

function goethe_decrypt(array $record, string $context): string
{
    $key = hash_hkdf('sha256', goethe_config()['secret'], 32, 'goethe-vault-v1', $context);
    $algorithm = (string) ($record['algorithm'] ?? '');
    $nonce = goethe_base64url_decode((string) ($record['nonce'] ?? ''));
    $ciphertext = goethe_base64url_decode((string) ($record['ciphertext'] ?? ''));
    if ($algorithm === 'xchacha20-poly1305' && function_exists('sodium_crypto_aead_xchacha20poly1305_ietf_decrypt')) {
        $plaintext = sodium_crypto_aead_xchacha20poly1305_ietf_decrypt($ciphertext, $context, $nonce, $key);
        if ($plaintext === false) {
            throw new RuntimeException('Integralność sejfu jest nieprawidłowa.');
        }
        return $plaintext;
    }
    if ($algorithm === 'aes-256-gcm' && function_exists('openssl_decrypt')) {
        $tag = goethe_base64url_decode((string) ($record['tag'] ?? ''));
        $plaintext = openssl_decrypt($ciphertext, 'aes-256-gcm', $key, OPENSSL_RAW_DATA, $nonce, $tag, $context);
        if ($plaintext === false) {
            throw new RuntimeException('Integralność sejfu jest nieprawidłowa.');
        }
        return $plaintext;
    }
    throw new RuntimeException('Algorytm sejfu jest niedostępny na tym serwerze.');
}
