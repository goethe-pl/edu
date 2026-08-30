#!/usr/bin/env python3
"""Generuje manifest plików wydania; sam manifest jest celowo wyłączony z listy."""
from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / 'RELEASE_MANIFEST.json'


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open('rb') as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b''):
            digest.update(block)
    return digest.hexdigest()


def main() -> None:
    files = []
    for path in sorted(ROOT.rglob('*')):
        if not path.is_file() or path == MANIFEST:
            continue
        relative = path.relative_to(ROOT).as_posix()
        if '/__pycache__/' in f'/{relative}/' or relative.endswith('.pyc'):
            continue
        files.append({
            'path': relative,
            'bytes': path.stat().st_size,
            'sha256': sha256(path),
        })
    document = {
        'project': 'goethe',
        'releaseUri': 'goethe://release/web/4.1.0',
        'version': '4.1.0',
        'stateSchema': 'goethe://schema/state/v5',
        'productionDomain': 'goethe.pl',
        'generatedAt': datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace('+00:00', 'Z'),
        'fileCount': len(files),
        'totalBytes': sum(item['bytes'] for item in files),
        'files': files,
    }
    MANIFEST.write_text(json.dumps(document, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'version': document['version'], 'fileCount': document['fileCount'], 'totalBytes': document['totalBytes']}, ensure_ascii=False))


if __name__ == '__main__':
    main()
