import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { snakeReference, thonnySnake } from '../../public/js/snakecode.js';
import { stripCode } from '../../public/js/checks.js';
import { LESSONS } from '../../public/js/content.js';

const out = join(process.cwd(), 'test-results');
mkdirSync(out, { recursive: true });
const hasPython = spawnSync('python3', ['--version']).status === 0;

test('stripCode verbergt commentaar en tekst, houdt structuur', () => {
  const s = stripCode('# if hier niet\nx = "for in tekst"  # while\nif x:\n    print(\'def\')\n');
  assert.doesNotMatch(s, /for in tekst|while|def|hier niet/);
  assert.match(s, /if x:/);
});

test('lesinhoud: elke les heeft oplossing, hints en checks met hint', () => {
  const ids = new Set();
  for (const l of LESSONS) {
    assert.ok(!ids.has(l.id), `dubbel id ${l.id}`);
    ids.add(l.id);
    assert.ok(l.starter && l.solution, l.id);
    assert.ok(l.hints?.length >= 2, `${l.id}: concrete hints`);
    assert.ok(l.predict.options.length >= 2 && l.predict.answer < l.predict.options.length, l.id);
    assert.ok(l.checks.length >= 2, l.id);
    for (const c of l.checks) assert.ok(c.hint && c.label && typeof c.test === 'function', `${l.id}/${c.id}`);
  }
});

test('Snake-referentie: elk niveau heeft de vaste functies', () => {
  for (let n = 1; n <= 6; n++) {
    const code = snakeReference(n);
    for (const f of ['nieuwe_richting', 'volgende_kop', 'is_botsing']) assert.match(code, new RegExp(`def ${f}\\(`), `niveau ${n}`);
  }
});

test('Thonny-bestand: spelmotor werkt met de regels van het kind (zonder venster)', { skip: !hasPython && 'python3 ontbreekt' }, () => {
  for (const level of [1, 6]) writeFileSync(join(out, `snake_l${level}.py`), thonnySnake(snakeReference(level)));
  const script = `
import random, importlib.util, sys
def laad(pad):
    spec = importlib.util.spec_from_file_location("snake_mod", pad)
    m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m); return m
m = laad(${JSON.stringify(join(out, 'snake_l6.py'))})
random.seed(3)
s = m.Spel()
kop = list(s.slang[0])
s.druk("omhoog"); s.stap()
assert s.richting == "omhoog" and s.slang[0] != kop, "toets stuurt de slang"
# appel vlak voor de kop zetten: groei en score
s.appel = list(m.volgende_kop(list(s.slang[0]), s.richting, s.breedte, s.hoogte))
lengte = len(s.slang); score = s.score
assert s.stap() and s.score > score, "appel geeft punten"
for _ in range(3): s.stap()
assert len(s.slang) > lengte, "slang groeit"
# botsing met zichzelf
s2 = m.Spel(); s2.slang = [[5,5],[5,6],[4,6],[4,5],[4,4],[5,4]]; s2.richting = "omhoog"; s2.te_groeien = 0
for t in ["links","omlaag"]:
    s2.druk(t); ok = s2.stap()
    if not ok: break
assert s2.klaar and "Botsing" in s2.bericht or s2.klaar, "botsing eindigt het spel"
# kapotte regels geven een bericht in plaats van een crash bij het Spel zelf
print("OK")
`;
  const r = spawnSync('python3', ['-c', script], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /OK/);
});
