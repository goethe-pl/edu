import { base64UrlToBytes, bytesToBase64Url, randomSecret } from './utils.js';

const DEVICE_ID_KEY = 'goethe://device/id/v1';

function serializeCredential(credential) {
  return {
    id: credential.id,
    rawId: bytesToBase64Url(credential.rawId),
    type: credential.type,
    authenticatorAttachment: credential.authenticatorAttachment || null,
    clientExtensionResults: credential.getClientExtensionResults?.() || {},
    response: credential.response.attestationObject
      ? {
          clientDataJSON: bytesToBase64Url(credential.response.clientDataJSON),
          attestationObject: bytesToBase64Url(credential.response.attestationObject),
          transports: credential.response.getTransports?.() || [],
        }
      : {
          clientDataJSON: bytesToBase64Url(credential.response.clientDataJSON),
          authenticatorData: bytesToBase64Url(credential.response.authenticatorData),
          signature: bytesToBase64Url(credential.response.signature),
          userHandle: credential.response.userHandle ? bytesToBase64Url(credential.response.userHandle) : null,
        },
  };
}

function publicKeyOptions(options) {
  const value = structuredClone(options);
  value.challenge = base64UrlToBytes(value.challenge);
  if (value.user?.id) value.user.id = base64UrlToBytes(value.user.id);
  if (Array.isArray(value.excludeCredentials)) {
    value.excludeCredentials = value.excludeCredentials.map((item) => ({ ...item, id: base64UrlToBytes(item.id) }));
  }
  if (Array.isArray(value.allowCredentials)) {
    value.allowCredentials = value.allowCredentials.map((item) => ({ ...item, id: base64UrlToBytes(item.id) }));
  }
  return value;
}

export class ApiClient extends EventTarget {
  constructor(store) {
    super();
    this.store = store;
    this.csrf = null;
    this.online = navigator.onLine;
    this.deviceId = localStorage.getItem(DEVICE_ID_KEY) || crypto.randomUUID?.() || randomSecret(18);
    localStorage.setItem(DEVICE_ID_KEY, this.deviceId);
    addEventListener('online', () => {
      this.online = true;
      this.dispatchEvent(new Event('online'));
    });
    addEventListener('offline', () => {
      this.online = false;
      this.dispatchEvent(new Event('offline'));
    });
  }

  async call(command, payload = {}, options = {}) {
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
    if (this.csrf && !options.skipCsrf) headers['X-CSRF-Token'] = this.csrf;
    const response = await fetch('./api/index.php', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify({
        command,
        payload,
        device: {
          id: this.deviceId,
          secret: this.store.getDeviceSecret(),
        },
      }),
    });
    const data = await response.json().catch(() => ({ ok: false, error: 'Nieprawidłowa odpowiedź serwera.' }));
    if (data.csrf) this.csrf = data.csrf;
    if (!response.ok || data.ok === false) {
      const error = new Error(data.error || `Błąd API ${response.status}`);
      error.code = data.code;
      error.status = response.status;
      throw error;
    }
    return data;
  }

  async environmentSignals(includeLocation = false) {
    const result = {
      locale: navigator.language || 'unknown',
      locales: (navigator.languages || []).slice(0, 4),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'unknown',
      platform: navigator.userAgentData?.platform || navigator.platform || 'unknown',
      mobile: navigator.userAgentData?.mobile ?? /Mobi/i.test(navigator.userAgent),
      screen: `${Math.round(screen.width / 100) * 100}x${Math.round(screen.height / 100) * 100}`,
      colorDepth: screen.colorDepth || null,
      touch: navigator.maxTouchPoints > 0,
      memoryClass: navigator.deviceMemory ? `${navigator.deviceMemory}GB` : 'unknown',
      coresClass: navigator.hardwareConcurrency ? String(Math.min(16, navigator.hardwareConcurrency)) : 'unknown',
    };
    if (includeLocation && navigator.geolocation) {
      try {
        const position = await new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: false,
          timeout: 5000,
          maximumAge: 86_400_000,
        }));
        result.location = {
          lat: Math.round(position.coords.latitude * 2) / 2,
          lon: Math.round(position.coords.longitude * 2) / 2,
          accuracyClass: Math.ceil(position.coords.accuracy / 1000) * 1000,
        };
      } catch {
        result.location = null;
      }
    }
    return result;
  }

  async bootstrap() {
    const signals = await this.environmentSignals(false);
    return this.call('goethe://command/identity/bootstrap/v1', { signals }, { skipCsrf: true });
  }

  async saveState(state, expectedRevision = 0) {
    return this.call('goethe://command/vault/save/v1', { state, expectedRevision });
  }

  async loadState() {
    return this.call('goethe://query/vault/load/v1', {});
  }

  async registerPasskey(label = 'Mój passkey') {
    if (!globalThis.PublicKeyCredential) throw new Error('Ta przeglądarka nie udostępnia WebAuthn.');
    const start = await this.call('goethe://command/passkey/register/options/v1', { label });
    const credential = await navigator.credentials.create({ publicKey: publicKeyOptions(start.publicKey) });
    if (!credential) throw new Error('Tworzenie passkey zostało anulowane.');
    return this.call('goethe://command/passkey/register/finish/v1', {
      label,
      credential: serializeCredential(credential),
    });
  }

  async recoverWithPasskey({ conditional = false } = {}) {
    if (!globalThis.PublicKeyCredential) throw new Error('Ta przeglądarka nie udostępnia WebAuthn.');
    const start = await this.call('goethe://command/passkey/auth/options/v1', {}, { skipCsrf: true });
    const request = { publicKey: publicKeyOptions(start.publicKey) };
    if (conditional) request.mediation = 'conditional';
    const credential = await navigator.credentials.get(request);
    if (!credential) throw new Error('Logowanie passkey zostało anulowane.');
    return this.call('goethe://command/passkey/auth/finish/v1', {
      credential: serializeCredential(credential),
      signals: await this.environmentSignals(false),
    }, { skipCsrf: true });
  }

  async listDevices() {
    return this.call('goethe://query/devices/list/v1', {});
  }

  async revokeDevice(deviceId) {
    return this.call('goethe://command/device/revoke/v1', { deviceId });
  }

  async deleteProfile() {
    return this.call('goethe://command/profile/delete/v1', { confirmation: 'USUŃ' });
  }
}
