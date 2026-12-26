'use strict';
// Quem usa cada peça. Trocar uma por vez travava: um conjunto de 4 peças, ou uma Mítica que só rende com outra calça, nunca aparecia.
// Aqui cada luta usa uma montagem sorteada, e a conta separa quanto vale cada atributo em cada herói. Todas as lutas
// ensinam sobre todas as peças, por isso poucas bastam. O que sai daqui é só candidato: quem decide são lutas novas.
const SLOTS = ['arma', 'habilidade', 'mouse', 'mousepad', 'teclado', 'idolo'];
const REFINO = [0, .03, .06, .09, .13, .17, .22, .28, .36, .45], CONJUNTO = [4, 6];
const clone = o => JSON.parse(JSON.stringify(o));

/** O que a peça dá com aquele refino: atributo cresce inteiro (o jogo arredonda), efeito cresce pela metade, golpe extra não cresce. */
function atributos(i, rf) {
  const n = Math.max(i.rf || 0, rf), b = REFINO[n], a = {}, soma = (k, v) => { a[k] = (a[k] || 0) + v; };
  for (const k in i.st || {}) soma(k, Math.round(i.st[k] * (1 + b)));
  for (const k in i.md || {}) soma(k, k === 'extraHits' ? i.md[k] : i.md[k] * (1 + b / 2));
  for (const x of i.idl || []) soma(x.k, x.v * (1 + b / 2));
  if (i.x && n >= 6) soma(i.x.k, i.x.v);
  return a;
}

/** Regressão linear com freio: X é uma lista de { nome: valor }, e o que aparece pouco fica perto de zero. vale: quanto conta cada linha (1 se não vier). */
function regressao(X, y, freio = 1, vale = null) {
  const cols = new Map(), q1 = vale || X.map(() => 1), n = q1.reduce((a, b) => a + b, 0);
  for (const x of X) for (const k in x) if (!cols.has(k)) cols.set(k, cols.size);
  const K = cols.size, my = y.reduce((a, b, i) => a + b * q1[i], 0) / n, m = new Float64Array(K), e = new Float64Array(K);
  const linhas = X.map(x => Object.keys(x).map(k => [cols.get(k), x[k]]));
  linhas.forEach((l, q) => { for (const [i, v] of l) { m[i] += v * q1[q] / n; e[i] += v * v * q1[q] / n; } });
  for (let i = 0; i < K; i++) e[i] = Math.sqrt(Math.max(1e-12, e[i] - m[i] * m[i])); // cada coluna na sua escala: ataque vale dezenas, recarga vale décimos
  const A = Array.from({ length: K }, () => new Float64Array(K + 1));
  linhas.forEach((l, q) => { for (const [i, v] of l) { const u = v * q1[q]; for (const [j, w] of l) A[i][j] += u * w; A[i][K] += u * (y[q] - my); } });
  for (let i = 0; i < K; i++) { for (let j = 0; j < K; j++) A[i][j] = (A[i][j] - n * m[i] * m[j]) / (e[i] * e[j]); A[i][K] /= e[i]; A[i][i] += freio * 10; }
  for (let i = 0; i < K; i++) for (let j = i + 1; j < K; j++) { const f = A[j][i] / A[i][i]; if (f) for (let k = i; k <= K; k++) A[j][k] -= f * A[i][k]; }
  const w = new Float64Array(K);
  for (let i = K - 1; i >= 0; i--) { let s = A[i][K]; for (let j = i + 1; j < K; j++) s -= A[i][j] * w[j]; w[i] = s / A[i][i]; }
  const peso = {}, dp = {}; let base = my; // dp: quanto cada coluna varia, para quem precisa da margem do peso
  for (const [k, i] of cols) { peso[k] = w[i] / e[i]; dp[k] = e[i]; base -= peso[k] * m[i]; }
  return { peso, dp, prever: x => { let a = base; for (const k in x) a += (peso[k] || 0) * x[k]; return a; } };
}

/**
 * Quanto cada coluna de X (0 ou 1) soma em y, com a variância: mínimos quadrados. O freio pesa como uma luta: some no meio
 * de milhares, mas com menos lutas que peças a conta não tem uma resposta só, e sem ele uma peça saía com +1852% (26/12).
 */
function efeitos(X, y, freio = 1) {
  const n = X.length, k = X[0].length + 1, A = Array.from({ length: k }, (_, i) => Array.from({ length: 2 * k }, (_, j) => (j === k + i || (i > 0 && i === j) ? (j < k ? freio : 1) : 0))), c = Array(k).fill(0), my = y.reduce((a, b) => a + b, 0) / n;
  X.forEach((l, r) => { const v = [1, ...l.map(x => x - 0.5)]; for (let i = 0; i < k; i++) { c[i] += v[i] * (y[r] - my); for (let j = 0; j < k; j++) A[i][j] += v[i] * v[j]; } });
  for (let i = 0; i < k; i++) { const d = A[i][i]; for (let j = 0; j < 2 * k; j++) A[i][j] /= d; // com o freio, a diagonal nunca zera
    for (let r = 0; r < k; r++) if (r !== i && A[r][i]) { const f = A[r][i]; for (let j = 0; j < 2 * k; j++) A[r][j] -= f * A[i][j]; } }
  const w = A.map(l => c.reduce((t, x, j) => t + l[k + j] * x, 0)), resto = X.reduce((t, l, r) => t + (y[r] - my - w[0] - l.reduce((q, x, j) => q + (x - 0.5) * w[j + 1], 0)) ** 2, 0) / Math.max(1, n - k);
  return w.slice(1).map((e, j) => ({ e, v: resto * A[j + 1][k + j + 1] }));
}

/** pool: { espaço: [ids] }; at: { id: atributos }; conj: { id: conjunto }; eq: { herói: { espaço: id } }. falta(eq): quanto as compras dela passam do saldo. */
function criar({ time, pool, at, conj, sorteio, falta = null }) {
  const X = [], Y = [[], [], []]; let M = null;
  const contar = (eq, h) => { const c = {}; for (const s of SLOTS) { const k = conj[eq[h][s]]; if (k) c[k] = (c[k] || 0) + 1; } return c; };
  const tracos = eq => {
    const f = {};
    for (const h of time) {
      for (const s of SLOTS) { const a = at[eq[h][s]]; for (const k in a || {}) f[`${h} ${k}`] = (f[`${h} ${k}`] || 0) + a[k]; }
      const c = contar(eq, h); for (const k in c) { if (c[k] >= 2) f[`${h} ${k} 2`] = 1; for (const n of CONJUNTO) if (c[k] >= n) f[`${h} ${k} ${n}`] = 1; }
    }
    return f;
  };
  const embaralha = v => { v = v.slice(); for (let i = v.length - 1; i > 0; i--) { const j = Math.floor(sorteio() * (i + 1)); [v[i], v[j]] = [v[j], v[i]]; } return v; };
  /** Põe a peça no herói; quem a usava fica com a que sai. */
  const trocar = (eq, h, s, id) => { const sai = eq[h][s], dono = id && time.find(q => eq[q][s] === id); eq[h][s] = id; if (dono) eq[dono][s] = sai; return eq; };
  const sortear = (centro, longe) => {
    const eq = clone(centro);
    for (const s of SLOTS) {
      if (longe || sorteio() < .25) { const p = pool[s].slice(); while (p.length < time.length) p.push(0); const v = embaralha(p); time.forEach((h, i) => { eq[h][s] = v[i]; }); }
      else if (pool[s].length && sorteio() < .6) trocar(eq, time[Math.floor(sorteio() * time.length)], s, pool[s][Math.floor(sorteio() * pool[s].length)]);
    }
    return eq;
  };
  const prever = (eq, pesos = [1, 1, .5]) => { const f = tracos(eq); return M.reduce((a, m, i) => a + pesos[i] * (i ? Math.max(0, Math.min(1, m.prever(f))) : m.prever(f)), 0); };
  // Quem passa do saldo perde para qualquer uma que cabe, e entre as que passam vale a que passa menos.
  const multa = eq => { const n = falta ? falta(eq) : 0; return n > 0 ? 100 + 100 * Math.log2(1 + n) : 0; };
  // Sobe trocando a melhor peça de cada vez até nada melhorar. forçar = { h, k, n }: o herói monta n peças daquele conjunto.
  const subir = (eq, pesos, forcar) => {
    const nota = z => prever(z, pesos) + (forcar ? 10 * Math.min(forcar.n, contar(z, forcar.h)[forcar.k] || 0) : 0) - multa(z);
    eq = clone(eq); let v = nota(eq);
    for (let mudou = true; mudou;) { mudou = false;
      for (const s of SLOTS) for (const h of time) for (const id of pool[s]) { if (eq[h][s] === id) continue;
        const sai = eq[h][s], dono = time.find(q => eq[q][s] === id); trocar(eq, h, s, id); const n = nota(eq);
        if (n > v + 1e-9) { v = n; mudou = true; } else { eq[h][s] = sai; if (dono) eq[dono][s] = id; } } }
    return eq;
  };
  return {
    trocar, sortear, prever,
    /** Quanto vale cada atributo naquele herói, já somando farm e chefe. */
    peso: (h, k) => (M[0].peso[`${h} ${k}`] || 0) + (M[1].peso[`${h} ${k}`] || 0) + .5 * (M[2].peso[`${h} ${k}`] || 0),
    aprender(amostras) { for (const { eq, y } of amostras) { X.push(tracos(eq)); y.forEach((v, i) => Y[i].push(v)); } M = Y.map(y => regressao(X, y)); },
    esquecer() { X.length = 0; for (const y of Y) y.length = 0; },
    /** As melhores montagens da conta: no geral, só no farm, só no chefe e uma para cada conjunto, de 4 e de 6, que dá para montar. */
    candidatos(centro) {
      const out = [], vistos = new Set([JSON.stringify(centro)]);
      const poe = eq => { const k = JSON.stringify(eq); if (!vistos.has(k)) { vistos.add(k); out.push(eq); } };
      const melhorDe = pesos => { let m = subir(centro, pesos); for (let t = 0; t < 8; t++) { const z = subir(sortear(centro, true), pesos); if (prever(z, pesos) - multa(z) > prever(m, pesos) - multa(m)) m = z; } return m; };
      const geral = melhorDe(); poe(geral); poe(subir(centro)); poe(melhorDe([1, 0, 0])); poe(melhorDe([.3, 1, 1]));
      const tem = {}; for (const s of SLOTS) for (const k of new Set(pool[s].map(i => conj[i]).filter(Boolean))) tem[k] = (tem[k] || 0) + 1;
      for (const h of time) for (const k in tem) for (const n of CONJUNTO) if (tem[k] >= n) poe(subir(geral, undefined, { h, k, n }));
      return out;
    },
  };
}

module.exports = { SLOTS, CONJUNTO, atributos, regressao, efeitos, criar };
