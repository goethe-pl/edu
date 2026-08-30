import { debounce, downloadJson, escapeHtml, nowIso } from '../../assets/js/core/utils.js';

export async function activate(context) {
  const statusBox = document.querySelector('#recovery-status');
  const syncButton = document.querySelector('#sync-now');
  const registerButton = document.querySelector('#register-passkey');
  const recoverButton = document.querySelector('#recover-passkey');
  const exportButton = document.querySelector('#export-state');
  const importInput = document.querySelector('#import-state-file');
  const devicesList = document.querySelector('#devices-list');
  const refreshDevices = document.querySelector('#refresh-devices');
  const deleteButton = document.querySelector('#delete-profile');
  const autoSyncToggle = document.querySelector('#auto-sync-toggle');
  const locationToggle = document.querySelector('#location-toggle');
  const networkBadge = document.querySelector('#network-status');

  let authenticated = false;
  let profileCreated = false;
  let busy = false;
  let lastSavedLocalRevision = -1;

  function setBusy(value, message = '') {
    busy = value;
    [syncButton, registerButton, recoverButton, deleteButton].forEach((button) => { button.disabled = value; });
    if (message) statusBox.dataset.busyMessage = message;
  }

  function renderStatus(extra = null) {
    const state = context.store.getState();
    const recovery = state.recovery;
    const online = navigator.onLine;
    networkBadge.textContent = online ? 'Online' : 'Offline';
    networkBadge.className = `status-pill ${online ? 'is-online' : 'is-offline'}`;
    autoSyncToggle.checked = Boolean(state.settings.autoSync);
    locationToggle.checked = Boolean(state.settings.askForLocation);

    let title = 'Postęp zapisany lokalnie';
    let text = 'Ta przeglądarka przechowuje pełny stan. Możesz wyeksportować kopię bez korzystania z serwera.';
    let className = 'local';
    if (authenticated) {
      title = 'Anonimowy sejf połączony';
      text = recovery.lastSyncAt
        ? `Ostatnia synchronizacja: ${new Intl.DateTimeFormat('pl-PL', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(recovery.lastSyncAt))}.`
        : 'Urządzenie zostało rozpoznane. Pierwsza synchronizacja nastąpi automatycznie.';
      className = 'connected';
    }
    if (!online) {
      title = 'Tryb offline';
      text = 'Możesz się uczyć. Zmiany trafią do sejfu po odzyskaniu połączenia.';
      className = 'offline';
    }
    if (extra?.error) {
      title = 'Synchronizacja wymaga uwagi';
      text = extra.error;
      className = 'warning';
    }
    statusBox.className = `recovery-status ${className}`;
    statusBox.innerHTML = `<span class="status-dot"></span><div><strong>${escapeHtml(title)}</strong><p>${escapeHtml(text)}</p></div>`;
    syncButton.hidden = !authenticated;
    registerButton.hidden = !authenticated;
    recoverButton.hidden = false;
    recoverButton.textContent = authenticated ? 'Użyj istniejącego passkey' : 'Odzyskaj przez passkey';
  }

  async function loadRemoteIfNewer(serverInfo) {
    if (!serverInfo?.vaultExists) return;
    const local = context.store.getState();
    const localServerRevision = Number(local.recovery.serverRevision || 0);
    const remoteRevision = Number(serverInfo.revision || 0);
    if (remoteRevision <= localServerRevision) return;
    const loaded = await context.api.loadState();
    if (!loaded.state) return;
    const remoteUpdated = Date.parse(loaded.state.meta?.updatedAt || loaded.updatedAt || 0);
    const localUpdated = Date.parse(local.meta?.updatedAt || 0);
    if (remoteUpdated >= localUpdated || Object.keys(local.progress || {}).length === 0) {
      loaded.state.recovery = {
        ...(loaded.state.recovery || {}),
        serverRevision: Number(loaded.revision || remoteRevision),
        lastSyncAt: nowIso(),
        status: 'connected',
      };
      context.store.replaceState(loaded.state, 'server-vault');
      context.ui.toast('Przywrócono najnowszy stan z anonimowego sejfu.', 'success');
    } else {
      context.store.dispatch('goethe://command/recovery/status/v1', {
        serverRevision: Number(loaded.revision || remoteRevision),
        status: 'connected',
      });
      await syncNow(true);
    }
  }

  async function bootstrap() {
    if (!navigator.onLine) {
      authenticated = false;
      renderStatus();
      return;
    }
    try {
      const result = await context.api.bootstrap();
      authenticated = Boolean(result.authenticated);
      profileCreated = Boolean(result.profileCreated);
      context.store.dispatch('goethe://command/recovery/status/v1', {
        status: authenticated ? 'connected' : 'local-only',
        profileHint: result.profileHint || null,
        risk: result.risk || null,
      });
      if (authenticated) await loadRemoteIfNewer(result);
      lastSavedLocalRevision = context.store.getState().meta.localRevision;
      renderStatus();
      if (authenticated) listDevices().catch(() => {});
      if (profileCreated) conditionalRecovery().catch(() => {});
    } catch (error) {
      authenticated = false;
      renderStatus({ error: error.message });
    }
  }

  async function syncNow(silent = false) {
    const state = context.store.getState();
    if (!authenticated || !navigator.onLine || busy) return false;
    setBusy(true, 'Synchronizacja…');
    try {
      const expectedRevision = Number(state.recovery.serverRevision || 0);
      const result = await context.api.saveState(state, expectedRevision);
      context.store.dispatch('goethe://command/recovery/status/v1', {
        serverRevision: Number(result.revision),
        lastSyncAt: result.updatedAt || nowIso(),
        status: 'connected',
      });
      lastSavedLocalRevision = context.store.getState().meta.localRevision;
      if (!silent) context.ui.toast('Postęp zapisano w anonimowym sejfie.', 'success');
      renderStatus();
      return true;
    } catch (error) {
      if (error.status === 409) {
        try {
          const remote = await context.api.loadState();
          const localUpdated = Date.parse(context.store.getState().meta.updatedAt || 0);
          const remoteUpdated = Date.parse(remote.state?.meta?.updatedAt || remote.updatedAt || 0);
          if (remoteUpdated > localUpdated) {
            remote.state.recovery = {
              ...(remote.state.recovery || {}),
              serverRevision: remote.revision,
              lastSyncAt: nowIso(),
              status: 'connected',
            };
            context.store.replaceState(remote.state, 'conflict-newer-server');
            context.ui.toast('Na serwerze była nowsza sesja — została przywrócona.', 'warning');
          } else {
            context.store.dispatch('goethe://command/recovery/status/v1', { serverRevision: remote.revision });
            setBusy(false);
            return syncNow(silent);
          }
        } catch (inner) {
          renderStatus({ error: inner.message });
        }
      } else {
        renderStatus({ error: error.message });
        if (!silent) context.ui.toast(`Nie udało się zsynchronizować: ${error.message}`, 'warning');
      }
      return false;
    } finally {
      setBusy(false);
    }
  }

  const scheduleSync = debounce(() => {
    const state = context.store.getState();
    if (!state.settings.autoSync || !authenticated || !navigator.onLine) return;
    if (state.meta.localRevision === lastSavedLocalRevision) return;
    syncNow(true);
  }, 1800);

  async function registerPasskey() {
    setBusy(true, 'Tworzenie passkey…');
    try {
      const result = await context.api.registerPasskey(`goethe.pl · ${new Intl.DateTimeFormat('pl-PL').format(new Date())}`);
      context.ui.toast('Passkey został dodany. Może służyć do odzyskania profilu na zgodnych urządzeniach.', 'success');
      await listDevices();
      return result;
    } catch (error) {
      context.ui.toast(error.name === 'NotAllowedError' ? 'Tworzenie passkey anulowano.' : error.message, 'warning');
      return null;
    } finally {
      setBusy(false);
      renderStatus();
    }
  }

  async function recover({ conditional = false } = {}) {
    if (busy && !conditional) return;
    if (!conditional) setBusy(true, 'Oczekiwanie na passkey…');
    try {
      const result = await context.api.recoverWithPasskey({ conditional });
      authenticated = true;
      context.store.dispatch('goethe://command/recovery/status/v1', {
        status: 'connected',
        profileHint: result.profileHint || null,
        risk: result.risk || null,
      });
      await loadRemoteIfNewer(result);
      if (!conditional) context.ui.toast('Profil został potwierdzony przez passkey.', 'success');
      renderStatus();
      await listDevices();
      return true;
    } catch (error) {
      if (!conditional && error.name !== 'NotAllowedError' && error.name !== 'AbortError') {
        context.ui.toast(error.message, 'warning');
      }
      return false;
    } finally {
      if (!conditional) setBusy(false);
    }
  }

  async function conditionalRecovery() {
    const state = context.store.getState();
    if (Object.keys(state.progress || {}).length || state.sessions.length) return;
    if (!globalThis.PublicKeyCredential?.isConditionalMediationAvailable) return;
    const available = await PublicKeyCredential.isConditionalMediationAvailable().catch(() => false);
    if (!available) return;
    document.querySelector('#passkey-autofill')?.focus({ preventScroll: true });
    await recover({ conditional: true });
  }

  async function listDevices() {
    if (!authenticated) {
      devicesList.innerHTML = '<p class="empty-state">Najpierw połącz anonimowy sejf.</p>';
      return;
    }
    try {
      const result = await context.api.listDevices();
      const devices = result.devices || [];
      const passkeys = result.passkeys || [];
      context.store.dispatch('goethe://command/recovery/status/v1', { devices });
      devicesList.innerHTML = `
        <div class="device-group">
          <h4>Urządzenia</h4>
          ${devices.length ? devices.map((device) => `
            <article class="device-row">
              <div><strong>${escapeHtml(device.label || 'Przeglądarka')}</strong><small>Ostatnio: ${escapeHtml(device.lastSeenLabel || 'brak danych')} · ${escapeHtml(device.networkHint || 'sieć ukryta')}</small></div>
              ${device.current ? '<span class="current-device">to urządzenie</span>' : `<button type="button" class="button button-small button-ghost" data-revoke-device="${escapeHtml(device.id)}">Usuń</button>`}
            </article>`).join('') : '<p class="empty-state">Brak zarejestrowanych urządzeń.</p>'}
        </div>
        <div class="device-group">
          <h4>Passkeys</h4>
          ${passkeys.length ? passkeys.map((passkey) => `<article class="device-row"><div><strong>${escapeHtml(passkey.label || 'Passkey')}</strong><small>Dodano: ${escapeHtml(passkey.createdLabel || '')}</small></div><span class="passkey-mark">klucz publiczny</span></article>`).join('') : '<p class="empty-state">Nie dodano jeszcze passkey.</p>'}
        </div>`;
      devicesList.querySelectorAll('[data-revoke-device]').forEach((button) => button.addEventListener('click', async () => {
        if (!confirm('Usunąć dostęp tego urządzenia?')) return;
        await context.api.revokeDevice(button.dataset.revokeDevice);
        await listDevices();
      }));
    } catch (error) {
      devicesList.innerHTML = `<p class="empty-state error">${escapeHtml(error.message)}</p>`;
    }
  }

  exportButton.addEventListener('click', () => {
    downloadJson(`goethe-kopia-${new Date().toISOString().slice(0, 10)}.json`, context.store.exportState());
  });
  importInput.addEventListener('change', async () => {
    const file = importInput.files?.[0];
    if (!file) return;
    try {
      const document = JSON.parse(await file.text());
      context.store.importState(document);
      context.ui.toast('Kopia została zaimportowana.', 'success');
      if (authenticated) scheduleSync();
    } catch (error) {
      context.ui.toast(`Nie można zaimportować kopii: ${error.message}`, 'warning');
    } finally {
      importInput.value = '';
    }
  });
  syncButton.addEventListener('click', () => syncNow(false));
  registerButton.addEventListener('click', registerPasskey);
  recoverButton.addEventListener('click', () => recover({ conditional: false }));
  refreshDevices.addEventListener('click', listDevices);
  autoSyncToggle.addEventListener('change', () => {
    context.store.dispatch('goethe://command/settings/change/v1', { autoSync: autoSyncToggle.checked });
    if (autoSyncToggle.checked) scheduleSync();
  });
  locationToggle.addEventListener('change', async () => {
    context.store.dispatch('goethe://command/settings/change/v1', { askForLocation: locationToggle.checked });
    if (locationToggle.checked && authenticated) {
      try {
        const signals = await context.api.environmentSignals(true);
        await context.api.call('goethe://command/device/signals/update/v1', { signals });
        context.ui.toast('Zapisano wyłącznie przybliżony obszar po udzieleniu zgody.', 'success');
      } catch (error) {
        context.ui.toast(`Lokalizacja nie została zapisana: ${error.message}`, 'warning');
      }
    }
  });
  deleteButton.addEventListener('click', async () => {
    const confirmation = prompt('Usunięcie jest nieodwracalne. Wpisz USUŃ, aby skasować anonimowy profil i sejf.');
    if (confirmation !== 'USUŃ') return;
    try {
      await context.api.deleteProfile();
      authenticated = false;
      context.store.dispatch('goethe://command/recovery/status/v1', {
        status: 'local-only', serverRevision: 0, lastSyncAt: null, profileHint: null, devices: [],
      });
      context.ui.toast('Anonimowy profil serwerowy został usunięty. Lokalny postęp pozostał na urządzeniu.', 'success');
      renderStatus();
      await bootstrap();
    } catch (error) {
      context.ui.toast(error.message, 'warning');
    }
  });

  context.store.addEventListener('changed', (event) => {
    if (event.detail.commandUri === 'goethe://command/recovery/status/v1') return;
    scheduleSync();
  });
  addEventListener('online', async () => { await bootstrap(); scheduleSync(); });
  addEventListener('offline', renderStatus);
  addEventListener('pagehide', () => {
    context.store.persistNow();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      context.store.persistNow();
      scheduleSync();
    }
  });

  renderStatus();
  await bootstrap();
  context.recovery = { bootstrap, syncNow, registerPasskey, recover, listDevices, isAuthenticated: () => authenticated };
  return context.recovery;
}
