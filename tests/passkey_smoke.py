#!/usr/bin/env python3
"""E2E WebAuthn z wirtualnym autentykatorem CTAP2.

Test tworzy passkey, zapisuje postęp w sejfie, czyści cookies/localStorage,
a następnie odzyskuje ten sam anonimowy profil na nowym urządzeniu logicznym.
"""
from __future__ import annotations

import json
import os
import socket
import subprocess
import tempfile
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
BROWSER_EXECUTABLE = os.environ.get('GOETHE_TEST_BROWSER', '/usr/bin/chromium')


def free_port() -> int:
    sock = socket.socket()
    sock.bind(('127.0.0.1', 0))
    port = sock.getsockname()[1]
    sock.close()
    return port


def close_onboarding(page) -> None:
    dialog = page.locator('#onboarding-dialog')
    if dialog.count() and dialog.evaluate('(el) => el.open'):
        page.click('#onboarding-close')


def main() -> None:
    with tempfile.TemporaryDirectory() as td:
        port = free_port()
        origin = f'http://localhost:{port}'
        data_dir = Path(td) / 'data'
        env = os.environ.copy()
        env.update({
            'GOETHE_DATA_DIR': str(data_dir),
            'GOETHE_APP_SECRET': 'passkey-smoke-secret-' + 'x' * 48,
            'GOETHE_RP_ID': 'localhost',
            'GOETHE_ORIGINS': origin,
        })
        proc = subprocess.Popen(
            ['php', '-S', f'127.0.0.1:{port}', '-t', str(ROOT)],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            env=env,
        )
        try:
            time.sleep(0.5)
            with sync_playwright() as pw:
                browser = pw.chromium.launch(
                    headless=True,
                    executable_path=BROWSER_EXECUTABLE,
                    args=['--no-sandbox', '--proxy-server=direct://', '--proxy-bypass-list=*'],
                )
                context = browser.new_context(viewport={'width': 1280, 'height': 900})
                # Utrzymujemy test deterministyczny: odzyskanie uruchamiamy ręcznie,
                # a nie przez conditional mediation podczas ładowania strony.
                context.add_init_script('''
                  if (globalThis.PublicKeyCredential) {
                    try {
                      Object.defineProperty(PublicKeyCredential, 'isConditionalMediationAvailable', {
                        value: async () => false,
                        configurable: true
                      });
                    } catch {}
                  }
                ''')
                page = context.new_page()
                errors: list[str] = []
                page.on('console', lambda msg: errors.append(f'console:{msg.type}:{msg.text}') if msg.type == 'error' else None)
                page.on('pageerror', lambda exc: errors.append(f'pageerror:{exc}'))

                cdp = context.new_cdp_session(page)
                cdp.send('WebAuthn.enable')
                authenticator = cdp.send('WebAuthn.addVirtualAuthenticator', {
                    'options': {
                        'protocol': 'ctap2',
                        'ctap2Version': 'ctap2_1',
                        'transport': 'internal',
                        'hasResidentKey': True,
                        'hasUserVerification': True,
                        'isUserVerified': True,
                        'automaticPresenceSimulation': True,
                    },
                })

                page.goto(origin + '/', wait_until='networkidle')
                page.wait_for_selector('html.app-ready')
                assert page.locator('#fatal-error').is_hidden()
                close_onboarding(page)
                page.click('[data-screen-link="recovery"]')
                page.wait_for_selector('#register-passkey:not([hidden])')
                page.click('#register-passkey')
                page.wait_for_selector('.passkey-mark', timeout=15_000)
                credentials = cdp.send('WebAuthn.getCredentials', {
                    'authenticatorId': authenticator['authenticatorId'],
                })['credentials']
                assert len(credentials) == 1 and credentials[0]['rpId'] == 'localhost'
                original_hint = page.evaluate('() => goethe.store.getState().recovery.profileHint')
                assert original_hint

                page.click('[data-screen-link="dashboard"]')
                page.click('[data-profile-id="active-recall"]')
                page.locator('#new-cards-range').evaluate(
                    "el => { el.value='1'; el.dispatchEvent(new Event('input',{bubbles:true})); }"
                )
                page.click('#start-session')
                page.wait_for_selector('[data-screen="learn"]:not([hidden])')
                if page.locator('#learner-answer').count():
                    page.locator('#learner-answer').fill('próba odzyskania')
                page.click('#reveal-answer')
                page.click('[data-grade="3"]')
                page.wait_for_selector('[data-screen="summary"]:not([hidden])')
                assert page.evaluate('() => Object.keys(goethe.store.getState().progress).length') == 1
                assert page.evaluate('() => goethe.recovery.syncNow(false)') is True
                assert page.evaluate('() => goethe.store.getState().recovery.serverRevision') >= 1

                # Symulacja świeżego urządzenia: brak cookies, urządzenia lokalnego i stanu.
                context.clear_cookies()
                page.evaluate('() => { localStorage.clear(); sessionStorage.clear(); }')
                page.goto(origin + '/', wait_until='networkidle')
                page.wait_for_selector('html.app-ready')
                close_onboarding(page)
                temporary_hint = page.evaluate('() => goethe.store.getState().recovery.profileHint')
                assert temporary_hint and temporary_hint != original_hint

                page.click('[data-screen-link="recovery"]')
                page.wait_for_selector('#recover-passkey')
                page.click('#recover-passkey')
                page.wait_for_function(
                    f'''() => goethe.store.getState().recovery.profileHint === {json.dumps(original_hint)}
                      && Object.keys(goethe.store.getState().progress).length > 0''',
                    timeout=20_000,
                )
                assert page.evaluate('() => goethe.store.getState().recovery.profileHint') == original_hint
                assert page.evaluate('() => Object.keys(goethe.store.getState().progress).length') == 1
                page.wait_for_selector('.passkey-mark')
                assert page.locator('.device-row').count() >= 3  # 2 urządzenia + passkey
                assert not errors, errors

                result = {
                    'ok': True,
                    'rpId': 'localhost',
                    'credentialCount': len(credentials),
                    'profileHintRestored': True,
                    'progressCardsRestored': 1,
                    'checks': [
                        'virtual CTAP2 authenticator', 'resident passkey registration',
                        'vault sync with state v5', 'fresh device bootstrap',
                        'passkey authentication', 'device attachment', 'remote state restore',
                        'no console errors',
                    ],
                }
                browser.close()

            (ROOT / 'tests/passkey-smoke-result.json').write_text(
                json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8'
            )
            print(json.dumps(result, ensure_ascii=False))
        finally:
            proc.terminate()
            proc.wait(timeout=5)


if __name__ == '__main__':
    main()
