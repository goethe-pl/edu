#!/usr/bin/env python3
from __future__ import annotations
import json, os, re, socket, subprocess, sys, tempfile, time
from collections import Counter
from pathlib import Path
from urllib.request import urlopen
from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parents[1]
RESULTS=[]

def check(name, fn):
    try:
        detail=fn() or 'OK'
        RESULTS.append({'name':name,'passed':True,'detail':str(detail)})
        print(f'✓ {name}: {detail}')
    except Exception as exc:
        RESULTS.append({'name':name,'passed':False,'detail':str(exc)})
        print(f'✗ {name}: {exc}')

def command(args, **kwargs):
    cp=subprocess.run(args,cwd=ROOT,text=True,capture_output=True,**kwargs)
    if cp.returncode:
        raise AssertionError((cp.stdout+'\n'+cp.stderr).strip())
    return (cp.stdout or cp.stderr).strip()

def validate(instance_path, schema_path):
    instance=json.loads((ROOT/instance_path).read_text(encoding='utf-8'))
    schema=json.loads((ROOT/schema_path).read_text(encoding='utf-8'))
    errors=sorted(Draft202012Validator(schema).iter_errors(instance),key=lambda e:list(e.path))
    if errors:
        raise AssertionError('; '.join(f'{"/".join(map(str,e.path))}: {e.message}' for e in errors[:8]))
    return f'{instance_path} zgodny z {schema_path}'

def all_json():
    files=list(ROOT.rglob('*.json'))+list(ROOT.rglob('*.webmanifest'))
    for path in files: json.loads(path.read_text(encoding='utf-8'))
    return f'{len(files)} plików JSON'

def cards_contract():
    cards=json.loads((ROOT/'data/cards-b1.json').read_text(encoding='utf-8'))['cards']
    assert len(cards)==60
    ids=[c['id'] for c in cards]
    assert len(set(ids))==60
    counts=Counter(c['deck'] for c in cards)
    assert counts==Counter({'nouns':20,'government':20,'sentences':20}), counts
    assert all(c.get('tags') and c['topic'] in c['tags'] for c in cards)
    assert all(c.get('contextDe') and c.get('contextPl') for c in cards)
    return f'60 unikalnych kart, talie {dict(counts)}'

def profiles_contract():
    profiles=json.loads((ROOT/'config/profiles.json').read_text(encoding='utf-8'))['profiles']
    assert len(profiles)==7
    assert len({p['id'] for p in profiles})==7
    assert len({p['uri'] for p in profiles})==7
    for p in profiles:
        assert sum(float(v) for v in p['modeMix'].values())>0
    office=next(p for p in profiles if p['id']=='office-silent')
    pronunciation=next(p for p in profiles if p['id']=='pronunciation')
    assert office['audioPolicy']=='force-off'
    assert pronunciation['audioPolicy']=='force-full'
    return '7 profili, polityki audio i interleaving poprawne'

def manifests_schema():
    validate('config/features.json','schemas/feature-manifest.schema.json')
    for path in sorted((ROOT/'features').glob('*/feature.json')):
        if path.parent.name.startswith('_'): continue
        instance=json.loads(path.read_text(encoding='utf-8'))
        schema=json.loads((ROOT/'schemas/feature-package.schema.json').read_text(encoding='utf-8'))
        errors=list(Draft202012Validator(schema).iter_errors(instance))
        assert not errors, f'{path}: {errors[0].message}'
    return 'root manifest + 8 pakietów'

def uri_contract():
    doc=json.loads((ROOT/'config/uri-catalog.json').read_text(encoding='utf-8'))
    uris=[e['uri'] for e in doc['entries']]
    assert len(uris)==len(set(uris))
    pattern=re.compile(r'^goethe://(command|event|query|feature|profile|schema|capability|state|device)/.+/v\d+$')
    assert all(pattern.match(u) for u in uris)
    # Wszystkie URI kontraktów pakietów muszą być w katalogu.
    refs=set()
    for path in (ROOT/'features').glob('*/feature.json'):
        if path.parent.name.startswith('_'): continue
        m=json.loads(path.read_text(encoding='utf-8'))
        refs.update([m['uri'],*m.get('provides',[]),*m.get('consumes',[]),*m.get('commands',[]),*m.get('events',[])])
    missing=refs-set(uris)
    assert not missing, f'brak w katalogu: {sorted(missing)}'
    return f'{len(uris)} unikalne URI'

def php_syntax():
    files=sorted(ROOT.rglob('*.php'))
    for path in files: command(['php','-l',str(path)])
    return f'{len(files)} plików PHP'

def js_syntax():
    files=sorted(ROOT.rglob('*.js'))+sorted(ROOT.rglob('*.mjs'))
    for path in files: command(['node','--check',str(path)])
    return f'{len(files)} plików JS/MJS'

def node_tests():
    outputs=[]
    for path in sorted((ROOT/'tests/js').glob('test-*.mjs')):
        outputs.append(command(['node',str(path)]))
    return '; '.join(outputs)

def feature_boundaries():
    return command([sys.executable,str(ROOT/'tests/test_feature_boundaries.py')])

def pwa_contract():
    manifest=json.loads((ROOT/'manifest.webmanifest').read_text(encoding='utf-8'))
    for icon in manifest['icons']:
        assert (ROOT/icon['src'].removeprefix('./')).is_file(), icon['src']
    sw=(ROOT/'sw.js').read_text(encoding='utf-8')
    assert "goethe-shell-v4.1.0" in sw
    refs=re.findall(r"'\./([^']+)'",sw)
    missing=[]
    for ref in refs:
        if ref in {'','index.php'}: continue
        if not (ROOT/ref).exists(): missing.append(ref)
    assert not missing, f'brak zasobów SW: {missing}'
    return f'{len(manifest["icons"])} ikony, cache {len(refs)} referencji'

def runtime_privacy():
    files=[ROOT/'index.php',ROOT/'assets/css/app.css',*ROOT.glob('assets/js/**/*.js'),*ROOT.glob('features/*/index.js')]
    hits=[]
    for path in files:
        text=path.read_text(encoding='utf-8')
        for match in re.finditer(r'https?://',text): hits.append(f'{path.relative_to(ROOT)}:{text.count(chr(10),0,match.start())+1}')
    assert not hits, f'zewnętrzne URL runtime: {hits}'
    return 'brak zewnętrznych bibliotek, fontów i trackerów'

def release_completeness():
    required=[
      'README_PL.md','VERSION.txt','CHANGELOG_PL.md','manifest.webmanifest','sw.js','offline.html',
      'docs/ARCHITEKTURA_PL.md','docs/URI_CATALOG_PL.md','docs/FEATURE_PACKAGE_GUIDE_PL.md',
      'docs/WDROZENIE_PLESK_PL.md','docs/CHECKLISTA_PRODUKCJA_PL.md','docs/RAPORT_TESTOW_PL.md',
      'schemas/state.schema.json','schemas/cards.schema.json','proto/goethe-events.proto',
      'features/_template/feature.json','features/_template/index.js'
    ]
    missing=[name for name in required if not (ROOT/name).is_file() or (ROOT/name).stat().st_size<10]
    assert not missing, f'brak/plik pusty: {missing}'
    return f'{len(required)} wymaganych artefaktów'


def api_integration():
    return command([sys.executable, str(ROOT/'tests/api_integration.py')])

def session_simulations():
    return command([sys.executable, str(ROOT/'tests/simulate_sessions.py')])

def health_smoke():
    with tempfile.TemporaryDirectory() as td:
        sock=socket.socket(); sock.bind(('127.0.0.1',0)); port=sock.getsockname()[1]; sock.close()
        env=os.environ.copy(); env.update({
          'GOETHE_DATA_DIR':str(Path(td)/'data'),
          'GOETHE_APP_SECRET':'test-secret-for-goethe-4.1.0-'+'x'*32,
          'GOETHE_RP_ID':'127.0.0.1',
          'GOETHE_ORIGINS':f'http://127.0.0.1:{port}',
        })
        proc=subprocess.Popen(['php','-S',f'127.0.0.1:{port}','-t',str(ROOT)],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,env=env)
        try:
            for _ in range(30):
                try:
                    with urlopen(f'http://127.0.0.1:{port}/api/health.php',timeout=1) as response:
                        doc=json.loads(response.read())
                    break
                except Exception: time.sleep(.1)
            else: raise AssertionError('serwer PHP nie wystartował')
            assert doc['ok'] is True, doc
            assert doc['version']=='4.1.0'
            with urlopen(f'http://127.0.0.1:{port}/',timeout=2) as response:
                html=response.read().decode('utf-8')
            assert 'goethe' in html and 'app.js?v=4.1.0' in html
            return f'HTTP {port}: health ready, index OK'
        finally:
            proc.terminate(); proc.wait(timeout=5)

check('JSON parse',all_json)
check('Cards schema',lambda:validate('data/cards-b1.json','schemas/cards.schema.json'))
check('Profiles schema',lambda:validate('config/profiles.json','schemas/session-profiles.schema.json'))
check('Cards contract',cards_contract)
check('Profiles contract',profiles_contract)
check('Feature manifests',manifests_schema)
check('Feature boundaries',feature_boundaries)
check('URI catalog',uri_contract)
check('PHP syntax',php_syntax)
check('JavaScript syntax',js_syntax)
check('Node unit tests',node_tests)
check('PWA contract',pwa_contract)
check('Runtime privacy',runtime_privacy)
check('Release completeness',release_completeness)
check('PHP/HTTP smoke',health_smoke)
check('API integration',api_integration)
check('Session simulations',session_simulations)

summary={'passed':sum(r['passed'] for r in RESULTS),'failed':sum(not r['passed'] for r in RESULTS),'skipped':0,'tests':RESULTS}
(ROOT/'tests/test-results.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps({'passed':summary['passed'],'failed':summary['failed']},ensure_ascii=False))
sys.exit(1 if summary['failed'] else 0)
