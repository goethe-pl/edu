#!/usr/bin/env python3
"""Integracyjny test anonimowego profilu, sejfu, CSRF i rewizji."""
from __future__ import annotations

import http.cookiejar
import json
import os
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def free_port() -> int:
    sock = socket.socket()
    sock.bind(('127.0.0.1', 0))
    port = sock.getsockname()[1]
    sock.close()
    return port


def main() -> None:
    with tempfile.TemporaryDirectory() as td:
        port = free_port()
        base = f'http://127.0.0.1:{port}'
        env = os.environ.copy()
        env.update({
            'GOETHE_DATA_DIR': str(Path(td) / 'data'),
            'GOETHE_APP_SECRET': 'api-integration-secret-' + 'x' * 48,
            'GOETHE_RP_ID': '127.0.0.1',
            'GOETHE_ORIGINS': base,
        })
        proc = subprocess.Popen(
            ['php', '-S', f'127.0.0.1:{port}', '-t', str(ROOT)],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            env=env,
        )
        try:
            for _ in range(40):
                try:
                    urllib.request.urlopen(f'{base}/api/health.php', timeout=1).read()
                    break
                except Exception:
                    time.sleep(0.1)
            else:
                raise AssertionError('Serwer PHP nie wystartował.')

            jar = http.cookiejar.CookieJar()
            opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
            device = {'id': 'device_api_test_001', 'secret': 's' * 48}
            csrf: str | None = None

            def call(command: str, payload: dict | None = None, *,
                     token: str | None = None, selected_device: dict | None = None,
                     origin: str | None = base, expected_status: int = 200) -> dict:
                body = json.dumps({
                    'command': command,
                    'payload': payload or {},
                    'device': selected_device or device,
                }).encode('utf-8')
                headers = {'Content-Type': 'application/json', 'Accept': 'application/json'}
                if origin is not None:
                    headers['Origin'] = origin
                if token:
                    headers['X-CSRF-Token'] = token
                req = urllib.request.Request(f'{base}/api/index.php', data=body, headers=headers, method='POST')
                try:
                    response = opener.open(req, timeout=4)
                    status = response.status
                    doc = json.loads(response.read())
                except urllib.error.HTTPError as exc:
                    status = exc.code
                    doc = json.loads(exc.read())
                assert status == expected_status, (command, status, doc)
                return doc

            bootstrap = call('goethe://command/identity/bootstrap/v1')
            assert bootstrap['ok'] and bootstrap['authenticated'] and bootstrap['profileCreated']
            csrf = bootstrap['csrf']
            assert csrf

            # Pełna kopia cookie bez prawidłowego sekretu urządzenia nie otwiera sejfu.
            wrong_secret = call(
                'goethe://query/vault/load/v1',
                token=csrf,
                selected_device={'id': device['id'], 'secret': 'z' * 48},
                expected_status=401,
            )
            assert wrong_secret['code'] == 'device_secret_failed'

            # Operacje zapisu wymagają CSRF.
            csrf_failure = call(
                'goethe://command/vault/save/v1',
                {'state': {'meta': {'schemaVersion': 5}}, 'expectedRevision': 0},
                expected_status=403,
            )
            assert csrf_failure['code'] == 'csrf_failed'

            state_v5 = {
                'meta': {
                    'schemaVersion': 5,
                    'schemaUri': 'goethe://schema/state/v5',
                    'appVersion': '4.1.0',
                    'updatedAt': '2026-08-29T20:00:00Z',
                    'localRevision': 7,
                },
                'settings': {'theme': 'dark'},
                'progress': {'n01': {'intervalDays': 3, 'dueAt': 1788200000000}},
                'sessions': [],
                'analytics': {'events': []},
                'recovery': {'serverRevision': 0},
                'activeSession': None,
                'probe': 'state-v5-roundtrip',
            }
            saved = call(
                'goethe://command/vault/save/v1',
                {'state': state_v5, 'expectedRevision': 0},
                token=csrf,
            )
            assert saved['revision'] == 1
            csrf = saved['csrf']

            loaded = call('goethe://query/vault/load/v1', token=csrf)
            assert loaded['revision'] == 1
            assert loaded['state']['probe'] == 'state-v5-roundtrip'
            assert loaded['state']['meta']['schemaVersion'] == 5
            csrf = loaded['csrf']

            conflict = call(
                'goethe://command/vault/save/v1',
                {'state': state_v5, 'expectedRevision': 0},
                token=csrf,
                expected_status=409,
            )
            assert conflict['code'] == 'revision_conflict' and conflict['revision'] == 1

            state_v5['meta']['localRevision'] = 8
            state_v5['probe'] = 'state-v5-second-revision'
            saved_again = call(
                'goethe://command/vault/save/v1',
                {'state': state_v5, 'expectedRevision': 1},
                token=csrf,
            )
            assert saved_again['revision'] == 2
            csrf = saved_again['csrf']

            devices = call('goethe://query/devices/list/v1', token=csrf)
            assert len(devices['devices']) == 1 and devices['devices'][0]['current'] is True
            csrf = devices['csrf']

            bad_origin = call(
                'goethe://query/devices/list/v1',
                token=csrf,
                origin='https://nie-goethe.example',
                expected_status=403,
            )
            assert bad_origin['code'] == 'origin_failed'

            deleted = call('goethe://command/profile/delete/v1', {'confirmation': 'USUŃ'}, token=csrf)
            assert deleted['deleted'] is True

            result = {
                'ok': True,
                'checks': [
                    'anonymous bootstrap', 'cookie plus device-secret binding', 'CSRF rejection',
                    'state schema v5 save/load', 'encrypted vault roundtrip', 'revision conflict',
                    'second revision', 'device list', 'origin rejection', 'profile deletion',
                ],
            }
            (ROOT / 'tests/api-integration-result.json').write_text(
                json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8'
            )
            print(json.dumps(result, ensure_ascii=False))
        finally:
            proc.terminate()
            proc.wait(timeout=5)


if __name__ == '__main__':
    main()
