#!/usr/bin/env python3
"""Sprawdza sumy, rozmiary i kompletność RELEASE_MANIFEST.json."""
from __future__ import annotations

import hashlib
import json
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
    document = json.loads(MANIFEST.read_text(encoding='utf-8'))
    assert document['project'] == 'goethe'
    assert document['version'] == '4.1.0'
    listed = {item['path']: item for item in document['files']}
    actual = {
        path.relative_to(ROOT).as_posix(): path
        for path in ROOT.rglob('*')
        if path.is_file() and path != MANIFEST
        and '/__pycache__/' not in f'/{path.relative_to(ROOT).as_posix()}/'
        and not path.name.endswith('.pyc')
    }
    assert set(listed) == set(actual), {
        'missingFromManifest': sorted(set(actual) - set(listed)),
        'missingFromDisk': sorted(set(listed) - set(actual)),
    }
    for relative, path in actual.items():
        item = listed[relative]
        assert item['bytes'] == path.stat().st_size, relative
        assert item['sha256'] == sha256(path), relative
    assert document['fileCount'] == len(actual)
    assert document['totalBytes'] == sum(path.stat().st_size for path in actual.values())
    print(json.dumps({'ok': True, 'version': document['version'], 'fileCount': len(actual)}, ensure_ascii=False))


if __name__ == '__main__':
    main()
