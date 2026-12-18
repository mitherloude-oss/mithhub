'use strict';
// Melhor fase para XP: luta cada fase perto da fronteira com o time de hoje.
const { Worker } = require('worker_threads'); const os = require('os'), fs = require('fs'), path = require('path');
const { abrir } = require('./sim');
const args = process.argv.slice(2), SAVE = path.resolve(args[0]), i0 = args.indexOf('--saida'), T0 = Date.now();
const S = JSON.parse(fs.readFileSync(SAVE, 'utf8')), g = abrir(SAVE), mx = S.prog.max;
const NW = Math.max(2, Math.min(10, os.cpus().length - 4)), livres = [], fila = [], pend = new Map(); let seq = 0;
for (let i = 0; i < NW; i++) { const w = new Worker(path.join(__dirname, 'trab.js'), { workerData: { save: SAVE } }); livres.push(w);
  w.on('message', m => { const p = pend.get(m.id); pend.delete(m.id); livres.push(w); m.err ? p.no(new Error(m.err)) : p.ok(m.out); andar(); }); w.on('error', e => { console.error(e); process.exit(1); }); }
function andar() { while (livres.length && fila.length) livres.pop().postMessage(fila.shift()); }
const lutar = (stage, de, ate) => { const ps = []; for (let i = de; i < ate; i += 4) { const seeds = []; for (let k = i; k < Math.min(ate, i + 4); k++) seeds.push(71 + k * 7919);
  ps.push(new Promise((ok, no) => { const id = ++seq; pend.set(id, { ok, no }); fila.push({ id, setup: null, stage, seeds }); })); } andar(); return Promise.all(ps).then(x => x.flat()); };
(async () => {
  const R = new Map(), soma = (v, f) => v.reduce((a, r) => a + f(r), 0);
  const roda = async (fs_, n) => { await Promise.all(fs_.map(async s => { const r = R.get(s) || []; r.push(...await lutar(s, r.length, n)); R.set(s, r); })); };
  // Perto da fronteira fase a fase; mais longe, de 5 em 5.
  const alvo = []; for (let s = Math.max(0, mx - 110); s <= mx; s++) if (mx - s <= 35 || s % 5 === 4) alvo.push(s);
  await roda(alvo, 4);
  // A derrota custa o tempo da luta inteira, por isso o XP vale só o que veio de vitória.
  const nota = s => { const v = R.get(s); return soma(v, r => (r.win ? r.x : 0)) / soma(v, r => r.d) * 60 * g.ev(`xpFrontMul(${s},${mx})`); };
  await roda([...alvo].sort((a, b) => nota(b) - nota(a)).slice(0, 10), 24);
  const L = alvo.filter(s => R.get(s).length >= 24).map(s => ({ fase: s, xp: Math.round(nota(s)), vit: soma(R.get(s), r => r.win) / R.get(s).length })).sort((a, b) => b.xp - a.xp);
  if (!L.some(x => x.fase === S.prog.cur)) { await roda([S.prog.cur], 24); }
  const atual = { fase: S.prog.cur, xp: Math.round(nota(S.prog.cur)), vit: soma(R.get(S.prog.cur), r => r.win) / R.get(S.prog.cur).length };
  const out = { atual, fases: L.slice(0, 8), fronteira: mx };
  if (i0 >= 0) fs.writeFileSync(args[i0 + 1], JSON.stringify(out));
  console.log(JSON.stringify(out), ((Date.now() - T0) / 1000).toFixed(0) + 's'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
