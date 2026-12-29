'use strict';
// O time inteiro de uma vez: heróis, habilidades e peças. Trocar um herói por vez travava num time que só melhora com duas
// trocas juntas, e quem entrava herdava as peças de quem saiu: um amplificador lutava com as peças do DPS e parecia pior do que é.
// Cada luta usa um time sorteado e a conta separa o que cada parte rende; os sorteios seguintes ficam em volta dos melhores.
// O que sai daqui é só candidato: quem decide são lutas novas contra o time atual.
const { SLOTS, CONJUNTO, regressao } = require('./distribuir');

// Quanto a conta desconfia do que viu pouco. Com 1 ela decorava as lutas e errava 2,4 vezes mais nas seguintes (conta 1, 26/12).
const FREIO = 10;

/**
 * herois: [{ id, a: personagem, fn: função, n: habilidades }]; cópias do mesmo personagem podem vir juntas, e um time nunca leva duas. pool: { espaço: [ids de peça] };
 * at: { peça: atributos }; conj: { peça: conjunto }; tamanho: quantos lutam; fixas: { herói: [i, j] } quando a habilidade não muda.
 * h.g: grupo de quem disputa a mesma vaga (os candidatos a carregador, carregador.js); um time leva no máximo um de cada grupo.
 */
function criarEquipe({ herois, pool, at, conj, sorteio, tamanho = 5, fixas = {} }) {
  const linhas = [[], []], notas = [[], []], vale = [[], []], por = new Map(herois.map(h => [h.id, h])), N = herois.length, briga = (x, y) => x.a === y.a || (x.g !== undefined && x.g === y.g);
  const duplas = h => { if (fixas[h.id]) return [fixas[h.id]]; const v = []; for (let i = 0; i < h.n; i++) for (let j = i + 1; j < h.n; j++) v.push([i, j]); return v; };
  const D = herois.map(duplas), nomeAb = ab => 'ab' + Math.min(...ab) + Math.max(...ab), par = (x, y) => (x < y ? `${x}+${y}` : `${y}+${x}`);
  const copias = new Map(); for (const h of herois) copias.set(h.a, (copias.get(h.a) || 0) + 1);
  let M = null; const erro = [null, null];
  /** O que há no time, em colunas. O atributo entra no personagem e na função dele: o que se aprende num tanque já serve para o outro. A cópia (`#id`) só diz o quanto ela é melhor ou pior que as outras: um Mítico com ataque 1 perde de um Lendário. */
  const tracos = ({ time, ab, eq }) => {
    const f = {}, soma = (k, v) => { f[k] = (f[k] || 0) + v; };
    time.forEach((id, q) => {
      const { a: p, fn } = por.get(id), c = {};
      soma(`${p}`, 1); if (copias.get(p) > 1) soma(`#${id}`, 1); soma(`${p} ${nomeAb(ab[id])}`, 1); for (let r = q + 1; r < time.length; r++) soma(par(p, por.get(time[r]).a), 1);
      for (const s of SLOTS) { const i = eq[id][s], a = at[i]; for (const k in a || {}) { soma(`${p} ${k}`, a[k]); soma(`${fn} ${k}`, a[k]); } if (conj[i]) c[conj[i]] = (c[conj[i]] || 0) + 1; }
      for (const k in c) for (const n of [2, ...CONJUNTO]) if (c[k] >= n) { soma(`${p} ${k} ${n}`, 1); soma(`${fn} ${k} ${n}`, 1); }
    });
    return f;
  };
  const embaralha = v => { v = v.slice(); for (let i = v.length - 1; i > 0; i--) { const j = Math.floor(sorteio() * (i + 1)); [v[i], v[j]] = [v[j], v[i]]; } return v; };
  const normal = () => Math.sqrt(-2 * Math.log(1 - sorteio())) * Math.cos(2 * Math.PI * sorteio());

  /** Um time ao acaso, com as peças ao acaso. */
  const aoAcaso = () => {
    const time = [], ab = {}, eq = {}; for (const h of embaralha(herois)) if (time.length < tamanho && !time.some(p => briga(por.get(p), h))) time.push(h.id);
    for (const id of time) { const v = duplas(por.get(id)); ab[id] = v[Math.floor(sorteio() * v.length)].slice(); eq[id] = {}; }
    for (const s of SLOTS) { const p = pool[s].slice(); while (p.length < time.length) p.push(0); const v = embaralha(p); time.forEach((id, i) => { eq[id][s] = v[i]; }); }
    return { time, ab, eq };
  };

  /** O time de hoje com até `n` heróis trocados e parte das peças embaralhada (mexe: quanto de cada espaço muda). */
  const perto = ({ time, ab, eq }, n = 2, mexe = .5) => {
    const x = JSON.parse(JSON.stringify({ time, ab, eq })), fora = embaralha(herois.map(h => h.id).filter(id => !time.includes(id)));
    for (let t = Math.floor(sorteio() * (n + 1)); t > 0 && fora.length; t--) { const id = fora.pop(), rivais = x.time.filter(p => briga(por.get(p), por.get(id))); if (rivais.length > 1) continue; const q = rivais.length ? x.time.indexOf(rivais[0]) : Math.floor(sorteio() * time.length), sai = x.time[q], v = duplas(por.get(id)); if (!time.includes(sai)) continue; x.time[q] = id; x.eq[id] = x.eq[sai]; x.ab[id] = v[Math.floor(sorteio() * v.length)]; delete x.eq[sai]; delete x.ab[sai]; }
    if (sorteio() < mexe) { const id = x.time[Math.floor(sorteio() * x.time.length)], v = duplas(por.get(id)); x.ab[id] = v[Math.floor(sorteio() * v.length)].slice(); }
    for (const s of SLOTS) if (sorteio() >= mexe) continue; else if (sorteio() < .5) { const v = embaralha(x.time.map(id => x.eq[id][s])); x.time.forEach((id, i) => { x.eq[id][s] = v[i]; }); } else if (pool[s].length) { const id = x.time[Math.floor(sorteio() * x.time.length)], i = pool[s][Math.floor(sorteio() * pool[s].length)], dono = x.time.find(q => x.eq[q][s] === i); if (dono) x.eq[dono][s] = x.eq[id][s]; x.eq[id][s] = i; }
    return x;
  };

  // Os pesos em tabelas, para comparar milhares de times por segundo. ruido > 0 sorteia cada peso dentro da margem dele:
  // o pouco testado aparece bem de vez em quando, luta, e a dúvida acaba.
  const FAM = [...new Set(SLOTS.flatMap(s => pool[s].map(i => conj[i]).filter(Boolean)))];
  const chaves = [...new Set(SLOTS.flatMap(s => pool[s].flatMap(i => Object.keys(at[i] || {}))))];
  function tabelas(pesos, ruido) {
    const w = (k, so) => { let t = 0; M.forEach((m, q) => { if (!pesos[q]) return; const e = m.dp[k]; let v = m.peso[k] || 0;
      if (ruido) v += normal() * ruido * (e ? m.sobra / (e * Math.sqrt(m.n + 10 * FREIO)) : so ? m.sobra : 0); t += pesos[q] * v; }); return t; };
    const fn = {}, daFn = (h, k) => (fn[h.fn + k] ??= w(`${h.fn} ${k}`));
    return {
      base: herois.map(h => w(`${h.a}`, 1) + (copias.get(h.a) > 1 ? w(`#${h.id}`, 1) : 0)),
      ab: herois.map((h, q) => { let m = null, v = -Infinity; for (const d of D[q]) { const x = w(`${h.a} ${nomeAb(d)}`, 1); if (x > v) { v = x; m = d; } } return { d: m, v }; }),
      par: herois.map((h, q) => herois.map((k, r) => (r > q && h.a !== k.a ? w(par(h.a, k.a), 1) : 0))),
      peca: herois.map(h => { const p = {}; for (const k of chaves) p[k] = w(`${h.a} ${k}`) + daFn(h, k); return SLOTS.map(s => pool[s].map(i => { let v = 0; for (const k in at[i] || {}) v += at[i][k] * p[k]; return v; })); }),
      set: herois.map(h => FAM.map(f => { const v = [0, 0, 0, 0, 0, 0, 0]; let t = 0; for (let n = 2; n <= 6; n++) { if (n === 2 || CONJUNTO.includes(n)) t += w(`${h.a} ${f} ${n}`) + daFn(h, `${f} ${n}`); v[n] = t; } return v; })),
    };
  }
  const familia = SLOTS.map(s => pool[s].map(i => (conj[i] ? FAM.indexOf(conj[i]) : -1)));
  const valor = (T, h, e) => { let v = 0; const c = new Uint8Array(FAM.length); for (let s = 0; s < e.length; s++) if (e[s] >= 0) { v += T.peca[h][s][e[s]]; const f = familia[s][e[s]]; if (f >= 0) c[f]++; } for (let f = 0; f < c.length; f++) if (c[f] > 1) v += T.set[h][f][c[f]]; return v; };
  /** As peças para esses heróis (índices): sobe trocando uma por vez, com o conjunto na conta. forcar = [herói, família, peças]. */
  function vestir(T, idx, forcar) {
    const e = idx.map(() => SLOTS.map(() => -1)), dono = SLOTS.map((_, s) => pool[SLOTS[s]].map(() => -1));
    const conta = (q, f) => e[q].reduce((n, k, s) => n + (k >= 0 && familia[s][k] === f ? 1 : 0), 0);
    const val = q => valor(T, idx[q], e[q]) + (forcar && forcar[0] === q ? 1e3 * Math.min(forcar[2], conta(q, forcar[1])) : 0);
    // Começa pela maior diferença de cada espaço, e não pela ordem dos heróis.
    SLOTS.forEach((_, s) => { const v = []; idx.forEach((h, q) => T.peca[h][s].forEach((x, k) => v.push([x, q, k]))); v.sort((a, b) => b[0] - a[0]); for (const [, q, k] of v) if (e[q][s] < 0 && dono[s][k] < 0) { e[q][s] = k; dono[s][k] = q; } });
    const vs = idx.map((_, q) => val(q));
    for (let mudou = true, volta = 0; mudou && volta < 12; volta++) { mudou = false;
      for (let s = 0; s < SLOTS.length; s++) for (let q = 0; q < idx.length; q++) for (let k = 0; k < pool[SLOTS[s]].length; k++) {
        const sai = e[q][s], d = dono[s][k]; if (sai === k) continue;
        e[q][s] = k; if (d >= 0) e[d][s] = sai; const a = val(q), b = d >= 0 ? val(d) : 0;
        if (a + b > vs[q] + (d >= 0 ? vs[d] : 0) + 1e-9) { vs[q] = a; if (d >= 0) vs[d] = b; dono[s][k] = q; if (sai >= 0) dono[s][sai] = d; mudou = true; } else { e[q][s] = sai; if (d >= 0) e[d][s] = k; } } }
    return { e, v: idx.reduce((t, h, q) => t + valor(T, h, e[q]), 0) };
  }
  const barrados = new Set(); // heróis que não pagam o próprio treino: não entram mais em proposta nenhuma
  const TIMES = []; (function monta(de, v) { if (v.length === tamanho) return void TIMES.push(v); for (let i = de; i < N; i++) if (!v.some(h => briga(herois[h], herois[i]))) monta(i + 1, [...v, i]); })(0, []);
  /** Os `n` melhores times pela conta, cada um com as peças já repartidas entre os cinco. */
  function melhores(T, n, vale = () => true) {
    const pot = herois.map((_, h) => T.base[h] + T.ab[h].v + T.peca[h].reduce((t, v) => t + (v.length ? Math.max(...v) : 0), 0));
    // Só os de cima passam para a conta com as peças repartidas; com 30 heróis são 142 mil times, então nada de ordenar todos.
    const cabe = n && Math.max(12, 3 * n), v = [];
    for (const idx of TIMES) {
      let t = 0; for (let q = 0; q < idx.length; q++) { t += pot[idx[q]]; for (let r = q + 1; r < idx.length; r++) t += T.par[idx[q]][idx[r]]; }
      if (!cabe || (v.length === cabe && t <= v[cabe - 1].t) || !vale(idx) || idx.some(h => barrados.has(herois[h].id))) continue;
      if (v.length === cabe) v.pop(); let i = v.length; while (i > 0 && v[i - 1].t < t) i--; v.splice(i, 0, { idx, t });
    }
    for (const x of v) { const r = vestir(T, x.idx); x.e = r.e; x.t += r.v - x.idx.reduce((t, h) => t + T.peca[h].reduce((u, l) => u + (l.length ? Math.max(...l) : 0), 0), 0); }
    return v.sort((a, b) => b.t - a.t).slice(0, n);
  }
  const abre = (T, { idx, e }) => ({ time: idx.map(h => herois[h].id), ab: Object.fromEntries(idx.map(h => [herois[h].id, T.ab[h].d.slice()])), eq: Object.fromEntries(idx.map((h, q) => [herois[h].id, Object.fromEntries(SLOTS.map((s, k) => [s, e[q][k] >= 0 ? pool[s][e[q][k]] : 0]))])) });
  const GERAL = [1, .38], CHEFE = [.3, .38], FARM = [1, .1]; // um chefe a mais vale perto de 0,38 na nota da análise
  return {
    tracos, aoAcaso, perto, times: TIMES.length,
    barrar: id => barrados.add(id),
    /** farm: XP por tempo contra o de hoje (null se perdeu); forca: até que fase o time vai; n e nFarm: por quantas lutas a linha vale. */
    aprender(amostras) {
      const novas = [[], []];
      for (const { x, farm, forca, n = 1, nFarm = n } of amostras) { const f = tracos(x); if (farm !== null) novas[0].push([f, farm, nFarm]); novas[1].push([f, forca / 10, n]); }
      // A dúvida é o erro nas lutas que a conta ainda não viu. Nas que ela já usou o erro sai umas dez vezes menor, e ela pararia de testar.
      const raiz = (m, v) => Math.sqrt(v.reduce((t, [f, y, n]) => t + n * (y - m.prever(f)) ** 2, 0) / v.reduce((t, l) => t + l[2], 0)), conta = v => regressao(v.map(l => l[0]), v.map(l => l[1]), FREIO, v.map(l => l[2]));
      novas.forEach((v, q) => { if (v.length < 8 || v.some(l => l[2] !== 1)) return; const e = M && M[q].n ? raiz(M[q], v) : raiz(conta(v.filter((_, i) => i % 2)), v.filter((_, i) => !(i % 2))); erro[q] = erro[q] === null ? e : (erro[q] + e) / 2; });
      novas.forEach((v, q) => v.forEach(([f, y, n]) => { linhas[q].push(f); notas[q].push(y); vale[q].push(n); }));
      if (linhas[1].length < 2) return;
      // Conta que não vence nem o farm: essa parte fica em branco, e o chefe decide sozinho.
      M = linhas.map((l, q) => (l.length < 2 ? { peso: {}, dp: {}, n: 0, sobra: 0, prever: () => 0 } : { ...regressao(l, notas[q], FREIO, vale[q]), n: vale[q].reduce((a, b) => a + b, 0), sobra: erro[q] ?? 0 }));
    },
    /** Quanto a conta espera do time (só serve para comparar um com outro). */
    prever: x => { const f = tracos(x); return GERAL[0] * M[0].prever(f) + GERAL[1] * M[1].prever(f); },
    /** O time x com as peças repartidas de novo, só entre as que pode; null quando falta peça para alguém. */
    vestirSo({ time, ab }, pode) {
      const T = tabelas(GERAL, 0); T.peca = T.peca.map(h => h.map((l, s) => l.map((v, k) => (pode.has(pool[SLOTS[s]][k]) ? v : -1e6))));
      const { e } = vestir(T, time.map(id => herois.indexOf(por.get(id)))), id = (q, s) => (e[q][s] >= 0 ? pool[SLOTS[s]][e[q][s]] : 0);
      return time.some((_, q) => SLOTS.some((_, s) => id(q, s) && !pode.has(id(q, s)))) ? null : { time, ab, eq: Object.fromEntries(time.map((h, q) => [h, Object.fromEntries(SLOTS.map((s, k) => [s, id(q, k)]))])) };
    },
    /** Quanto vale cada atributo naquele herói, já somando farm e chefe. */
    peso: (id, k) => M.reduce((t, m, q) => t + GERAL[q] * ((m.peso[`${por.get(id).a} ${k}`] || 0) + (m.peso[`${por.get(id).fn} ${k}`] || 0)), 0),
    /** As `n` melhores trocas de uma coisa só no time x: uma peça (quem a usava fica com a que sai) ou uma dupla de habilidades. */
    vizinhos(x, n) {
      const v = [], base = this.prever(x), copia = () => JSON.parse(JSON.stringify({ time: x.time, ab: x.ab, eq: x.eq }));
      for (const id of x.time) {
        for (const s of SLOTS) for (const i of pool[s]) { if (x.eq[id][s] === i) continue; const z = copia(), dono = x.time.find(q => x.eq[q][s] === i); z.eq[id][s] = i; if (dono) z.eq[dono][s] = x.eq[id][s]; v.push(z); }
        for (const d of duplas(por.get(id))) if (nomeAb(d) !== nomeAb(x.ab[id])) { const z = copia(); z.ab[id] = d.slice(); v.push(z); }
      }
      return v.map(z => ({ z, v: this.prever(z) - base })).sort((a, b) => b.v - a.v).slice(0, n).map(o => o.z);
    },
    /** Os próximos times a lutar: o melhor de cada sorteio dos pesos. com: a lista de heróis que têm de estar no 1º, no 2º... */
    propor(n, ruido = 1, com = []) { return Array.from({ length: n }, (_, i) => { const T = tabelas(GERAL, ruido), x = abre(T, (com[i] && melhores(T, 1, idx => com[i].every(id => idx.some(h => herois[h].id === id)))[0]) || melhores(T, 1)[0]); return { ...x, forca: 10 * M[1].prever(tracos(x)) }; }); },
    /** Candidatos: os melhores times no geral, no farm e no chefe, e o melhor time com cada pedido (`com`: heróis que têm de estar; `de`: o time de onde só pode mudar o que `com` ocupa); os primeiros também com um conjunto forçado. sem: heróis que não podem estar neles. */
    candidatos({ geral = 10, farm = 3, chefe = 5, pedidos = [], sem = [] } = {}) {
      const out = [], vistos = new Set(), poe = (T, x) => { const z = abre(T, x), k = JSON.stringify(z); if (!vistos.has(k)) { vistos.add(k); out.push(z); } };
      const outro = idx => !idx.some(h => sem.includes(herois[h].id)), T = tabelas(GERAL, 0), top = melhores(T, geral, outro); top.forEach(x => poe(T, x));
      for (const [pesos, n] of [[FARM, farm], [CHEFE, chefe]]) { const Q = tabelas(pesos, 0); melhores(Q, n, outro).forEach(x => poe(Q, x)); }
      for (const { com, de } of pedidos) melhores(T, 1, idx => { const ids = idx.map(h => herois[h].id); return com.every(id => ids.includes(id)) && (!de || ids.every(id => com.includes(id) || de.includes(id))); }).forEach(x => poe(T, x));
      const tem = FAM.map((_, f) => familia.filter(l => l.includes(f)).length);
      for (const x of top.slice(0, 2)) { const v = []; x.idx.forEach((h, q) => FAM.forEach((_, f) => { for (const n of CONJUNTO) if (tem[f] >= n) v.push(vestir(T, x.idx, [q, f, n])); })); v.sort((a, b) => b.v - a.v).slice(0, 6).forEach(r => poe(T, { idx: x.idx, e: r.e })); }
      return out;
    },
  };
}

// Pontos de uma luta (metade pela vitória, metade pela vida tirada) contra um chefe d fases acima da força do time, medido nas contas.
const CURVA = [[1, -25], [.97, -18], [.86, -10], [.51, 0], [.31, 10], [.21, 20], [.12, 35], [0, 60]];
/** A força do time, em fases, que uma luta mostra. */
function forcaDe(fase, pontos) {
  const i = Math.max(1, CURVA.findIndex(([p]) => p <= pontos)), [p1, d1] = CURVA[i - 1], [p2, d2] = CURVA[i];
  return fase - (d1 + (d2 - d1) * Math.min(1, (p1 - pontos) / (p1 - p2)));
}

/**
 * A força que UMA luta mostra, com o tempo e a vida do chefe: vencer rápido vale mais que vencer no fim. Só com vitória e vida,
 * o erro era 1,6 vez maior (12 mil lutas de 240 times nas quatro contas, 26/12): o mesmo que jogar fora mais da metade das lutas.
 */
function forcaDaLuta(fase, { win, bf, d }) { const t = (d - (win ? 1.4 : 2.4)) / 100; return fase + (win ? 35.9 - 8.9 * t : -16.7 + 53.8 * (1 - (bf || 0)) - 14.9 * t); }

/** Quantos times de `n` personagens dá para montar, com `v` cópias de cada um. */
function quantosTimes(v, n) { const t = [1, ...Array(n).fill(0)]; for (const c of v) for (let i = n; i > 0; i--) t[i] += c * t[i - 1]; return t[n]; }

module.exports = { criarEquipe, forcaDe, forcaDaLuta, quantosTimes };
