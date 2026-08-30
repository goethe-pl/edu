#!/usr/bin/env python3
from __future__ import annotations
import json, re, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
features = ROOT / 'features'
errors=[]
provides={}
manifests={}
for directory in sorted(p for p in features.iterdir() if p.is_dir() and not p.name.startswith('_')):
    manifest_path=directory/'feature.json'
    if not manifest_path.is_file():
        errors.append(f'{directory.name}: brak feature.json'); continue
    m=json.loads(manifest_path.read_text(encoding='utf-8'))
    manifests[m['id']]=m
    if m['id'] != directory.name: errors.append(f'{directory.name}: id={m["id"]}')
    if not (directory/m['entry'].removeprefix('./')).is_file(): errors.append(f'{m["id"]}: brak entry {m["entry"]}')
    for service in m.get('provides',[]):
        if service in provides: errors.append(f'{service}: dwóch dostawców {provides[service]} i {m["id"]}')
        provides[service]=m['id']
    source=(directory/'index.js').read_text(encoding='utf-8')
    for target in re.findall(r"(?:from\s+|import\()['\"]([^'\"]+)", source):
        if '/features/' in target or re.search(r'\.\./[^/]+/index\.js$',target):
            errors.append(f'{m["id"]}: niedozwolony import pakietu {target}')
for fid,m in manifests.items():
    for dep in m.get('dependsOn',[]):
        if dep not in manifests: errors.append(f'{fid}: brak zależności {dep}')
    for service in m.get('consumes',[]):
        if service not in provides: errors.append(f'{fid}: brak dostawcy {service}')
# cykle
visiting=set(); visited=set()
def visit(fid):
    if fid in visiting: errors.append(f'cykl zależności przy {fid}'); return
    if fid in visited: return
    visiting.add(fid)
    for dep in manifests[fid].get('dependsOn',[]):
        if dep in manifests: visit(dep)
    visiting.remove(fid); visited.add(fid)
for fid in manifests: visit(fid)
if errors:
    print('\n'.join(errors)); sys.exit(1)
print(f'feature-boundaries: ok ({len(manifests)} pakietów, {len(provides)} capabilities)')
