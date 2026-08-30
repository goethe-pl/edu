#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
python3 tests/run_tests.py
python3 tests/browser_smoke.py
python3 tests/passkey_smoke.py
python3 tests/generate_release_manifest.py
python3 tests/verify_release_manifest.py
printf '\nGoethe 4.1.0: pełna brama wydania zakończona powodzeniem.\n'
