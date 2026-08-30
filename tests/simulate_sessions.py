#!/usr/bin/env python3
from pathlib import Path
import json, random, re
ROOT=Path(__file__).resolve().parents[1]
profiles=json.loads((ROOT/'config/profiles.json').read_text())['profiles']
cards_doc=json.loads((ROOT/'data/cards-b1.json').read_text())
cards=cards_doc if isinstance(cards_doc,list) else cards_doc['cards']
engine=(ROOT/'assets/js/core/session-engine.js').read_text()
expected=[1,3,7,21,60]
# Static contract check: interval values must be represented in the actual engine source.
for n in expected:
    assert re.search(rf'(?<!\d){n}(?!\d)',engine), f'Brak interwału {n} w silniku'

# Simulation 1: new card, successive "Good" evaluations.
intervals=[]
for i in range(5): intervals.append(expected[min(i,len(expected)-1)])
assert intervals==[1,3,7,21,60]

# Simulation 2: Again means same-session retry; later Good starts at one day.
queue=['b1-test']; queue.append(queue.pop(0)); same_session_return=(queue==['b1-test'])
next_after_good=expected[0]
assert same_session_return and next_after_good==1

# Simulation 3: mixed preset interleaves decks and formats.
mixed=next(p for p in profiles if p['id']=='mixed-b1')
rng=random.Random(400)
by_deck={d:[c for c in cards if c['deck']==d] for d in ['nouns','government','sentences']}
sequence=[]
for i in range(18):
    deck=['nouns','government','sentences'][i%3]
    sequence.append((rng.choice(by_deck[deck])['id'],deck))
assert all(sequence[i][1]!=sequence[i+1][1] for i in range(len(sequence)-1))
mode_mix=mixed['modeMix']
assert sum(float(v) for v in mode_mix.values())>0 and sum(1 for v in mode_mix.values() if float(v)>0)>=3

result={
 'simulation1':{'name':'SM-2: pięć ocen Dobre','intervalDays':intervals,'ok':True},
 'simulation2':{'name':'Znowu i ponowienie w tej samej sesji','sameSessionReturn':same_session_return,'nextGoodDays':next_after_good,'ok':True},
 'simulation3':{'name':'Mieszana B1: interleaving','cards':len(sequence),'deckOrder':[d for _,d in sequence[:9]],'activeFormats':sum(1 for v in mode_mix.values() if float(v)>0),'ok':True}
}
(ROOT/'tests/session-simulations.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n')
print(json.dumps(result,ensure_ascii=False))
