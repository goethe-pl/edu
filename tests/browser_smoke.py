#!/usr/bin/env python3
"""Minimalny test E2E bez zależności od zewnętrznej sieci.

Uruchomienie:
    python3 tests/browser_smoke.py

Opcjonalnie można wskazać przeglądarkę zmienną GOETHE_TEST_BROWSER.
"""
from __future__ import annotations

import json
import os
import socket
import subprocess
import tempfile
import time
from pathlib import Path

from playwright.sync_api import Page, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
BROWSER_EXECUTABLE = os.environ.get('GOETHE_TEST_BROWSER', '/usr/bin/chromium')


def free_port() -> int:
    sock = socket.socket()
    sock.bind(('127.0.0.1', 0))
    port = sock.getsockname()[1]
    sock.close()
    return port


def close_onboarding(page: Page) -> None:
    dialog = page.locator('#onboarding-dialog')
    if dialog.count() and dialog.evaluate('(el) => el.open'):
        page.click('#onboarding-close')


def assert_no_horizontal_overflow(page: Page) -> None:
    overflow = page.evaluate('''() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth
    })''')
    assert overflow['scrollWidth'] <= overflow['clientWidth'] + 1, overflow


def run_desktop_flow(browser, base_url: str) -> dict:
    context = browser.new_context(viewport={'width': 1280, 'height': 900}, accept_downloads=True)
    page = context.new_page()
    errors: list[str] = []
    page.on('console', lambda msg: errors.append(f'console:{msg.type}:{msg.text}') if msg.type == 'error' else None)
    page.on('pageerror', lambda exc: errors.append(f'pageerror:{exc}'))

    page.goto(base_url, wait_until='networkidle')
    page.wait_for_selector('html.app-ready')
    assert page.locator('#fatal-error').is_hidden()
    close_onboarding(page)
    assert page.locator('.profile-card').count() == 7
    assert_no_horizontal_overflow(page)

    page.click('[data-profile-id="active-recall"]')
    page.locator('#new-cards-range').evaluate(
        "el => { el.value='1'; el.dispatchEvent(new Event('input',{bubbles:true})); }"
    )
    page.click('#start-session')
    page.wait_for_selector('[data-screen="learn"]:not([hidden])')
    textarea = page.locator('#learner-answer')
    if textarea.count():
        textarea.fill('testowa odpowiedź nie może trafić do eksportu')
    page.click('#reveal-answer')
    page.click('[data-grade="3"]')
    page.wait_for_selector('[data-screen="summary"]:not([hidden])')
    summary_text = page.locator('#session-summary-content').inner_text().lower()
    assert 'sesja ukończona' in summary_text

    page.click('#summary-open-stats')
    assert page.locator('#export-analytics-csv').is_visible()

    with page.expect_download() as csv_download_info:
        page.click('#export-analytics-csv')
    csv_download = csv_download_info.value
    csv_path = Path(csv_download.path())
    csv_text = csv_path.read_text(encoding='utf-8-sig')
    assert 'cardId,deck,topic,format,direction,grade' in csv_text.replace('\r', '')
    assert 'testowa odpowiedź' not in csv_text

    with page.expect_download() as json_download_info:
        page.click('#export-analytics-json')
    json_download = json_download_info.value
    json_path = Path(json_download.path())
    exported = json.loads(json_path.read_text(encoding='utf-8'))
    assert exported['format'] == 'goethe-analytics'
    assert 'testowa odpowiedź' not in json.dumps(exported, ensure_ascii=False)

    page.click('[data-screen-link="settings"]')
    assert page.locator('#tts-support-status').is_visible()
    page.click('[data-theme-choice="dark"]')
    assert page.locator('html').get_attribute('data-theme') == 'dark'

    stored = page.evaluate("() => localStorage.getItem('goethe://state/v5')")
    assert stored and json.loads(stored)['meta']['schemaVersion'] == 5
    page.reload(wait_until='networkidle')
    page.wait_for_selector('html.app-ready')
    assert page.locator('#fatal-error').is_hidden()
    assert not errors, errors
    context.close()
    return {
        'viewport': 'desktop-1280x900',
        'checks': [
            'bootstrap', '7 profiles', 'one-card active-recall session', 'summary',
            'analytics CSV/JSON privacy export', 'TTS settings', 'dark theme',
            'state v5 persistence', 'reload', 'no horizontal overflow', 'no console errors',
        ],
    }


def run_mobile_flow(browser, base_url: str) -> dict:
    context = browser.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    page = context.new_page()
    errors: list[str] = []
    page.on('console', lambda msg: errors.append(f'console:{msg.type}:{msg.text}') if msg.type == 'error' else None)
    page.on('pageerror', lambda exc: errors.append(f'pageerror:{exc}'))
    page.goto(base_url, wait_until='networkidle')
    page.wait_for_selector('html.app-ready')
    assert page.locator('#fatal-error').is_hidden()
    close_onboarding(page)
    assert page.locator('.profile-card').count() == 7
    assert page.locator('#start-session').is_visible()
    assert_no_horizontal_overflow(page)
    assert not errors, errors
    context.close()
    return {
        'viewport': 'mobile-390x844',
        'checks': ['bootstrap', 'profile selector', 'start control', 'no horizontal overflow', 'no console errors'],
    }



def run_pwa_offline_flow(browser, base_url: str) -> dict:
    context = browser.new_context(viewport={'width': 1024, 'height': 768})
    page = context.new_page()
    errors: list[str] = []
    page.on('console', lambda msg: errors.append(f'console:{msg.type}:{msg.text}') if msg.type == 'error' else None)
    page.on('pageerror', lambda exc: errors.append(f'pageerror:{exc}'))
    page.goto(base_url, wait_until='networkidle')
    page.wait_for_selector('html.app-ready')
    close_onboarding(page)
    page.wait_for_function("() => navigator.serviceWorker?.ready.then(r => Boolean(r.active))", timeout=20_000)
    page.reload(wait_until='networkidle')
    page.wait_for_selector('html.app-ready')
    assert page.evaluate('() => Boolean(navigator.serviceWorker.controller)')
    context.set_offline(True)
    page.reload(wait_until='domcontentloaded')
    page.wait_for_selector('html.app-ready', timeout=15_000)
    assert page.locator('#fatal-error').is_hidden()
    assert page.locator('.profile-card').count() == 7
    assert page.locator('#network-status').inner_text().strip().lower() == 'offline'
    assert not errors, errors
    context.set_offline(False)
    context.close()
    return {
        'viewport': 'pwa-offline-1024x768',
        'checks': ['service worker install', 'controlled reload', 'offline navigation', 'offline app bootstrap', 'offline status', 'no console errors'],
    }

def main() -> None:
    with tempfile.TemporaryDirectory() as td:
        port = free_port()
        env = os.environ.copy()
        env.update({
            'GOETHE_DATA_DIR': str(Path(td) / 'data'),
            'GOETHE_APP_SECRET': 'browser-smoke-secret-' + 'x' * 40,
            'GOETHE_RP_ID': 'localhost',
            'GOETHE_ORIGINS': f'http://localhost:{port}',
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
                base_url = f'http://localhost:{port}/'
                result = {
                    'ok': True,
                    'url': base_url,
                    'browserExecutable': BROWSER_EXECUTABLE,
                    'flows': [run_desktop_flow(browser, base_url), run_mobile_flow(browser, base_url), run_pwa_offline_flow(browser, base_url)],
                }
                browser.close()
            (ROOT / 'tests/browser-smoke-result.json').write_text(
                json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8'
            )
            print(json.dumps(result, ensure_ascii=False))
        finally:
            proc.terminate()
            proc.wait(timeout=5)


if __name__ == '__main__':
    main()
