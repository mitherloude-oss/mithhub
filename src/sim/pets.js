'use strict';
// Melhores pets do time de hoje, para XP e para passar de fase. Mede cada bônus em cada herói, monta a melhor
// distribuição e confere com lutas que a busca não viu. Bônus de equipe (EXP, ouro, movimento): só o maior conta.
const { Worker } = require('worker_threads'); const os = require('os'), fs = require('fs'), path = require('path');
const { abrir } = require('./sim');
const args = process.argv.slice(2), SAVE = path.resolve(args[0]), i0 = args.indexOf('--saida'), log = console.log.bind(console);
const S = JSON.parse(fs.readFileSync(SAVE, 'utf8')), g = abrir(SAVE), mx = S.prog.max;
const NW = Math.max(1, Math.min(8, Math.floor(os.cpus().length / 2))), livres = [], fila = [], pend = new Map(); let seq = 0;
for (let i = 0; i < NW; i++) { const w = new Worker(path.join(__dirname, 'trab.js'), { workerData: { save: SAVE } }); livres.push(w);
  w.on('message', m => { const p = pend.get(m.id); pend.delete(m.id); livres.push(w); m.err ? p.no(new Error(m.err)) : p.ok(m.out); andar(); }); w.on('error', e => { console.error(e); process.exit(1); }); }
function andar() { while (livres.length && fila.length) livres.pop().postMessage(fila.shift()); }
const lutar = (setup, stage, n, base) => { const ps = []; for (let i = 0; i < n; i += 4) { const seeds = []; for (let k = i; k < Math.min(n, i + 4); k++) seeds.push(base + k * 7919);
  ps.push(new Promise((ok, no) => { const id = ++seq; pend.set(id, { ok, no }); fila.push({ id, setup: { ...setup, equipe: 1 }, stage, seeds }); })); } andar(); return Promise.all(ps).then(x => x.flat()); };
(async () => {
  const soma = (v, f) => v.reduce((a, r) => a + f(r), 0);
  const time = S.party.map(id => S.heroes.find(h => h.id === id)).filter(Boolean), P = S.pets || {}, chaves = Object.keys(P);
  const SC = g.ev('PET.SC'), equipe = new Set(g.ev('Object.keys(PET.TEAM).filter(k=>PET.TEAM[k])')), bonus = [...new Set(chaves.flatMap(k => P[k].ln || []))];
  if (!time.length || !chaves.length) throw new Error('sem pets');
  const hoje = time.map(h => (h.pt && P[h.pt] ? h.pt : '')), semPets = () => Object.fromEntries(time.map(h => [h.id, { pt: '' }]));
  const com = a => ({ heroes: Object.fromEntries(time.map((h, i) => [h.id, { pt: a[i] }])) });
  const vit = v => soma(v, r => r.win) / v.length, xp = v => soma(v, r => (r.win ? r.x : 0)) / soma(v, r => r.d) * 60, luta = v => soma(v, r => r.win + 1 - (r.bf || 0)) / v.length;
  // Primeiro chefe que o time ainda não vence sempre: num chefe fácil todo pet empata.
  let chefe = mx - (mx % 10) + 9; for (let k = 0; k < 12 && vit(await lutar(null, chefe, 12, 31)) > 0.9; k++) chefe += 10;
  // Onde o time perde não há XP para comparar: vale o chefe mais alto que ele ainda vence.
  let farm = S.prog.cur; for (let k = 0; k < 15 && farm > 10 && vit(await lutar(null, farm, 12, 47)) < 0.5; k++) farm = farm - (farm % 10) - 1;
  const out = {};
  for (const [nome, fase, nota] of [['xp', farm, xp], ['chefe', chefe, luta]]) {
    // O bônus de um pet comum é menor que a sorte de uma luta: mede no tamanho de um Supremo e desconta depois.
    const FORTE = 6, base = nota(await lutar({ heroes: semPets() }, fase, 64, 101)) || 1e-9, ganho = {};
    await Promise.all(bonus.flatMap(b => (equipe.has(b) ? [0] : time.map((_, i) => i)).map(async i => {
      const hs = semPets(); hs[time[i].id].pt = '__t';
      const v = nota(await lutar({ heroes: hs, pets: { __t: { sp: P[chaves[0]].sp, r: FORTE, ln: [b], medir: 1 } } }, fase, 64, 101));
      const x = Math.max(0, v - base) / base; for (const j of equipe.has(b) ? time.map((_, j) => j) : [i]) (ganho[b] = ganho[b] || [])[j] = x;
    })));
    const val = (k, i) => soma((P[k].ln || []).filter(b => !equipe.has(b)), b => ganho[b][i] * SC[P[k].r] / SC[FORTE]);
    const geral = a => soma([...equipe], b => Math.max(0, ...a.filter(k => k && (P[k].ln || []).includes(b)).map(k => ganho[b][0] * SC[P[k].r] / SC[FORTE])));
    // Poucos candidatos por herói, mais os melhores de cada bônus de equipe, para testar toda combinação.
    const cand = new Set(hoje.filter(Boolean)); time.forEach((_, i) => [...chaves].sort((a, b) => val(b, i) - val(a, i)).slice(0, 5).forEach(k => cand.add(k)));
    for (const b of equipe) chaves.filter(k => (P[k].ln || []).includes(b)).sort((a, c) => P[c].r - P[a].r).slice(0, 1).forEach(k => cand.add(k));
    let melhores = []; const lista = [...cand].slice(0, 14), N = Math.min(time.length, lista.length);
    const anda = (a, v) => { const i = a.length; if (i === time.length) { if (a.filter(Boolean).length < N) return; const t = v + geral(a); if (melhores.length < 4 || t > melhores[3].t) { melhores.push({ a: a.slice(), t }); melhores.sort((x, y) => y.t - x.t); melhores = melhores.slice(0, 4); } return; }
      for (const k of lista) if (!a.includes(k)) { a.push(k); anda(a, v + val(k, i) + (hoje[i] === k ? 1e-6 : 0)); a.pop(); }
      if (lista.length < time.length && a.filter(x => !x).length < time.length - N) { a.push(''); anda(a, v); a.pop(); } };
    anda([], 0);
    const medir = async (a, n, b) => { const v = await lutar(com(a), fase, n, b); return { a, n: nota(v), xp: Math.round(xp(v) * g.ev(`xpFrontMul(${fase},${mx})`)), vit: vit(v), dano: soma(v, r => 1 - (r.bf || 0)) / v.length }; };
    const prova = await Promise.all(melhores.map(m => medir(m.a, 96, 900001))); prova.sort((x, y) => y.n - x.n);
    // A escolhida e a de hoje lutam de novo, com outras sementes: a melhor de quatro sempre parece um pouco melhor do que é.
    const [antes, depois] = await Promise.all([medir(hoje, 160, 5000011), medir(prova[0].a, 160, 5000011)]), muda = depois.n > antes.n * 1.01 && prova[0].a.some((k, i) => k !== hoje[i]);
    // Pet só soma bônus: herói sem pet sempre ganha o melhor livre, mesmo que o ganho fique abaixo do ruído.
    const cheio = hoje.slice(), usados = new Set(hoje.filter(Boolean));
    hoje.forEach((k, i) => { if (k) return;
      const nota2 = c => val(c, i) + geral(cheio.map((x, j) => (j === i ? c : x))) + P[c].r * 1e-6;
      const c = [...chaves].filter(c => !usados.has(c)).sort((x, y) => nota2(y) - nota2(x))[0];
      if (c) { cheio[i] = c; usados.add(c); } });
    const encher = !muda && cheio.some((k, i) => k !== hoje[i]);
    const fica = muda ? depois : encher ? await medir(cheio, 160, 5000011) : antes;
    out[nome] = { fase, antes: { xp: antes.xp, vit: antes.vit, dano: antes.dano }, depois: { xp: fica.xp, vit: fica.vit, dano: fica.dano }, pets: time.map((h, i) => ({ heroi: h.id, de: hoje[i], para: fica.a[i] })), ...(encher ? { encheu: 1 } : {}) };
  }
  if (i0 >= 0) fs.writeFileSync(args[i0 + 1], JSON.stringify(out));
  log(JSON.stringify(out)); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
