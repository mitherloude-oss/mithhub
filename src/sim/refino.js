'use strict';
// Análise de refino: quanto o time de hoje ganha com cada peça dele no +6, na mesma régua da análise da conta (XP/min
// no farm, vida do chefe que ele ainda não vence sempre e metade do chefe seguinte), com todos no mesmo nível.
// Cada grupo de lutas sorteia METADE das peças no +6 (e o grupo seguinte leva a outra metade): toda luta mede todas as
// peças de uma vez, e a conta separa quanto veio de cada uma. Uma peça por vez pedia 25 vezes mais lutas para a mesma
// certeza: com 19 mil lutas a margem era de 2,3% e o ganho de uma peça boa é 3% (26/12).
// No +6 a peça ganha uma linha extra sorteada: metade das vezes um atributo, metade um efeito. Cada grupo usa uma linha
// diferente, e o ganho é a média: nem o melhor sorteio nem o pior.
// Opções: --custos arquivo ({id: fragmentos prováveis até o +6}) --saldo N (fragmentos da conta) --saida arquivo --lutas N
const { Worker } = require('worker_threads'); const os = require('os'), fs = require('fs'), path = require('path');
const { abrir } = require('./sim'), { efeitos } = require('./distribuir');
const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const SAVE = path.resolve(args[0]), ALVO = 6, GRUPO = 4, T0 = Date.now(), LIMITE = 10 * 60000;
const S = JSON.parse(fs.readFileSync(SAVE, 'utf8')), g = abrir(SAVE), mx = S.prog.max;
const CUSTOS = JSON.parse(fs.readFileSync(opt('custos'), 'utf8')), SALDO = +opt('saldo', 0), ORC = +opt('lutas', 20000);
const NW = Math.max(1, Math.min(8, Math.floor(os.cpus().length / 2))), livres = [], fila = [], pend = new Map(); let seq = 0, lutas = 0;
for (let i = 0; i < NW; i++) { const w = new Worker(path.join(__dirname, 'trab.js'), { workerData: { save: SAVE } }); livres.push(w);
  w.on('message', m => { const p = pend.get(m.id); pend.delete(m.id); livres.push(w); m.err ? p.no(new Error(m.err)) : p.ok(m.out); andar(); }); w.on('error', e => { console.error(e); process.exit(1); }); }
function andar() { while (livres.length && fila.length) livres.pop().postMessage(fila.shift()); }

const H = new Map(S.heroes.map(h => [h.id, h])), I = new Map(S.items.map(i => [i.id, i]));
const time = S.party.filter(id => H.has(id)), NIV = Math.max(...time.map(id => H.get(id).lv));
const nivel = Object.fromEntries(time.map(id => [id, { lv: NIV }]));
/** As linhas extras possíveis da raridade, no valor médio, atributo e efeito alternados. */
const LINHAS = {}; for (const r of new Set(S.items.map(i => i.r))) LINHAS[r] = g.ev(`(()=>{const a=STATS.map(k=>({t:'st',k,v:Math.round((RAR[${r}].imin+RAR[${r}].imax)/2)})),b=IDOL_GEN.map(k=>({t:'idl',k,v:Math.round(IDOLS[k].base*IDOL_SCALE[${r}]*RF_XEFF*1e3)/1e3})),n=a.length*b.length*2,o=[];for(let i=0;i<n;i++)o.push(i%2?b[(i>>1)%b.length]:a[(i>>1)%a.length]);return o})()`);
let estado = 71; const sorte = () => { estado = (estado + 0x6d2b79f5) >>> 0; let t = Math.imul(estado ^ (estado >>> 15), 1 | estado); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
/** Um grupo de lutas com estas peças no +6, cada uma com uma linha extra sorteada. */
function grupo(ids, stage, seeds) {
  const rf = {}, x = {}; for (const id of ids) { const it = I.get(id), l = LINHAS[it.r]; rf[id] = ALVO; if (!it.x) x[id] = l[Math.floor(sorte() * l.length)]; }
  lutas += seeds.length;
  return new Promise((ok, no) => { const id = ++seq; pend.set(id, { ok, no }); fila.push({ id, setup: { heroes: nivel, rf, x }, stage, seeds }); });
}
const sementes = (base, i, n = GRUPO) => Array.from({ length: n }, (_, k) => base + (i + k) * 7919);
function lutar(ids, stage, n, base) { const ps = []; for (let i = 0; i < n; i += GRUPO) ps.push(grupo(ids, stage, sementes(base, i, Math.min(GRUPO, n - i)))); andar(); return Promise.all(ps).then(v => v.flat()); }
const med = v => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0), ponto = r => 0.5 * r.win + 0.5 * (1 - (r.bf || 0)), vit = v => med(v.map(r => r.win));
const xpm = v => v.reduce((a, r) => a + r.x, 0) / v.reduce((a, r) => a + r.d, 0) * 60 * vit(v);
(async () => {
  if (!time.length) throw new Error('sem time');
  const base9 = x => Math.floor(x / 10) * 10 + 9;
  const fs9 = [110, 100, 90, 80, 70, 60].map(d => base9(mx - d - 1)).filter(x => x > 0); if (!fs9.length) fs9.push(Math.max(0, mx - 1));
  const ritmos = await Promise.all(fs9.map(async f => xpm(await lutar([], f, 8, 5)) * g.ev(`typeof xpFrontMul==='function'?xpFrontMul(${f},${mx}):1`))), FARM = fs9[ritmos.indexOf(Math.max(...ritmos))];
  // O primeiro chefe que o time vence menos de 70%: perto de 100% (ou sem arranhar) toda peça empataria.
  const bs = Array.from({ length: 17 }, (_, i) => base9(mx - 41 + i * 10)).filter(x => x > 0), r = await Promise.all(bs.map(b => lutar([], b, 16, 5)));
  let k = r.findIndex(v => vit(v) < 0.7); if (k < 0) k = bs.length - 1;
  if (k > 0 && med(r[k].map(x => 1 - (x.bf || 0))) < 0.1) k--; else if (k > 0 && vit(r[k]) < 0.05 && vit(r[k - 1]) < 0.95) k--;
  const PUSH = bs[k], PUSH2 = PUSH + 10;
  const pecas = time.flatMap(id => Object.values(H.get(id).eq || {}).filter(i => I.has(i) && (I.get(i).rf || 0) < ALVO && CUSTOS[i] > 0));
  const out = { fase: FARM, chefe: PUSH, nivel: NIV, pecas: [], juntas: null };
  if (pecas.length) {
    // Onde a sorte pesa mais, mais lutas: 10% no farm, 55% no chefe, 35% no seguinte.
    const D = { f: { fase: FARM, p: 0.1, X: [], r: [] }, p: { fase: PUSH, p: 0.55, X: [], r: [] }, q: { fase: PUSH2, p: 0.35, X: [], r: [] } }, RODADA = 2000;
    for (let feitas = 0, i = 0; feitas < ORC && (feitas === 0 || Date.now() - T0 < LIMITE); feitas += RODADA) {
      await Promise.all(Object.values(D).map(async d => {
        const pares = Math.max(1, Math.round(RODADA * d.p / GRUPO / 2)), ps = [];
        for (let j = 0; j < pares; j++) { const l = pecas.map(() => (sorte() < 0.5 ? 1 : 0));
          for (const x of [l, l.map(v => 1 - v)]) { const s = sementes(100000, i); i += GRUPO; ps.push(grupo(pecas.filter((_, k) => x[k]), d.fase, s).then(r => r.map(y => ({ x, y })))); } }
        andar(); for (const { x, y } of (await Promise.all(ps)).flat()) { d.X.push(x); d.r.push(y); }
      }));
    }
    const ritmo = D.f.r.map(r => (r.win ? r.x / r.d : 0)), mB = med(ritmo) || 1;
    const [ef, ep, eq] = [efeitos(D.f.X, ritmo.map(x => x / mB)), efeitos(D.p.X, D.p.r.map(ponto)), efeitos(D.q.X, D.q.r.map(ponto))];
    const v = pecas.map((id, k) => ({ id, ganho: ef[k].e + ep[k].e + 0.5 * eq[k].e, margem: Math.sqrt(ef[k].v + ep[k].v + 0.25 * eq[k].v), farm: ef[k].e, chefe: ep[k].e }));
    const rende = x => x.ganho / CUSTOS[x.id]; v.sort((a, b) => rende(b) - rende(a)); out.pecas = v;
    // As claras que cabem no saldo (ou a melhor), juntas, contra o time de hoje e com sementes que ninguém viu: é o que a conta ganha.
    const claras = v.filter(x => x.ganho > 2 * x.margem); let resta = SALDO;
    const leva = claras.filter(x => CUSTOS[x.id] <= resta && ((resta -= CUSTOS[x.id]), true)).map(x => x.id); if (!leva.length && claras.length) leva.push(claras[0].id);
    if (leva.length) {
      const N = [48, 640, 256], medir = async (ids, b) => { const [f, p, q] = await Promise.all([lutar(ids, FARM, N[0], b + 11), lutar(ids, PUSH, N[1], b + 23), lutar(ids, PUSH2, N[2], b + 37)]); return { f, p, q }; };
      const [A, B] = await Promise.all([medir(leva, 900000011), medir([], 900000011)]), va = w => { const u = med(w); return med(w.map(y => (y - u) ** 2)) / Math.max(1, w.length - 1); };
      const d = k => med(A[k].map(ponto)) - med(B[k].map(ponto)), vd = k => va(A[k].map(ponto)) + va(B[k].map(ponto));
      out.juntas = { ids: leva, ganho: xpm(A.f) / (xpm(B.f) || 1) - 1 + d('p') + 0.5 * d('q'), margem: Math.sqrt(vd('p') + 0.25 * vd('q')), xp: [Math.round(xpm(B.f)), Math.round(xpm(A.f))], vit: [vit(B.p), vit(A.p)], dano: [B, A].map(x => med(x.p.map(r => 1 - (r.bf || 0)))) };
    }
  }
  out.lutas = lutas; out.seg = Math.round((Date.now() - T0) / 1000);
  if (opt('saida')) fs.writeFileSync(opt('saida'), JSON.stringify(out));
  console.log(JSON.stringify(out)); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
