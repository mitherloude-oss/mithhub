'use strict';
// Triagem rápida de MUITOS itens e heróis novos: poucas lutas em todos, muitas só em quem sobra, e confirmação com lutas novas.
// Opções: [--itens novos|todos|id,id] [--herois novos|todos|nada|id,id] [--mercado arquivo] [--saida arquivo]
// Sem opções: testa o que está marcado como novo no save. --cheio dá todas as lutas a todos (só para validar a triagem).
const { Worker } = require('worker_threads');
const os = require('os'), fs = require('fs'), path = require('path');
const { abrir } = require('./sim');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const ORIG = path.resolve(args[0] && !args[0].startsWith('--') ? args[0] : path.join(__dirname, '../../dados/saves/save-atual.json'));
const CHEIO = args.includes('--cheio'), RF = +opt('rf', 3), T0 = Date.now();
const SLOTS = ['arma', 'habilidade', 'mouse', 'mousepad', 'teclado', 'idolo'];
const SLOTN = { arma: 'Arma', habilidade: 'Capacete', mouse: 'Peitoral', mousepad: 'Calça', teclado: 'Bota', idolo: 'Acessório' };
const RAR = ['Comum', 'Incomum', 'Raro', 'Épico', 'Lendário', 'Mítico', 'Supremo'];
// Cortes tirados do histórico (59 análises, 166 trocas aceitas até 17/12). --sem-cortes desliga todos, para auditar.
//  1. nenhuma peça Rara ou pior entrou;  2. nenhuma peça 2+ raridades abaixo da que saiu entrou;
//  3. herói entra na vaga da própria função (cura e amplificador valem como uma). EXCEÇÃO: Mítico+ e personagem sem
//     histórico testam todas as vagas, porque a Karen Suprema empatou no lugar do Aeron (lição 26).
const CORTES = !args.includes('--sem-cortes');
const COM_HISTORICO = new Set(['Isa', 'Mirelle', 'Raga', 'Rey', 'Aeron', 'Brax', 'Kael', 'Thorum', 'Elyon', 'Seraphine', 'Corrupt', 'Karen', 'Koda', 'Naja']);
const seg = () => ((Date.now() - T0) / 1000).toFixed(0) + 's';

// Todos no mesmo nível (visão de longo prazo), num save temporário.
const S = JSON.parse(fs.readFileSync(ORIG, 'utf8'));
// --mercado arquivo.json: só os anúncios lidos da tela do Mercado entram no teste, com o preço no nome.
const MERCADO = opt('mercado'); let FALHAS = [];
if (MERCADO) { const { converter } = require('./mercado-tela'), c = converter(abrir(ORIG), JSON.parse(fs.readFileSync(MERCADO, 'utf8')));
  for (const x of [...S.items, ...S.heroes]) x.nw = false; S.items.push(...c.itens); S.heroes.push(...c.herois); FALHAS = c.falhas;
  console.log(`Mercado: ${c.itens.length} itens e ${c.herois.length} heróis lidos, ${c.falhas.length} sem leitura ${c.falhas.slice(0, 3).join(' | ')}`); }
const NIV = +opt('nivel', Math.max(...S.heroes.filter(h => S.party.includes(h.id)).map(h => h.lv)));
const NIVEL_REAL = new Map(S.heroes.filter(h => h.lv > 0).map(h => [h.id, h.lv]));
for (const h of S.heroes) { h.lv = NIV; h.xp = 0; }
const SAVE = path.join(os.tmpdir(), `triagem-${process.pid}.json`);
fs.writeFileSync(SAVE, JSON.stringify(S));
process.on('exit', () => fs.rmSync(SAVE, { force: true }));
const H = new Map(S.heroes.map(h => [h.id, h])), I = new Map(S.items.map(i => [i.id, i]));
const g = abrir(SAVE), EXIBE = g.ev('Object.fromEntries(Object.values(ITEM_NAMES).flat().map(n=>[n,inm(n)]))'), tag = x => (x.mk ? `(${x.mk})` : '#' + x.id);
const AG = g.ev('AGENTS.map(a=>({n:a.name,fn:a.role==="healer"||a.role==="buffer"?"apoio":a.role,ab:a.abil.map(x=>x.n||x.name)}))');
const nomeH = id => `${AG[H.get(id).a].n} ${RAR[H.get(id).r]} ${tag(H.get(id))}`;
const nomeI = id => (I.get(id) ? `${EXIBE[I.get(id).nm] || I.get(id).nm} ${RAR[I.get(id).r]} ${tag(I.get(id))}` : '(vazio)');

// Sobra processador para os jogos abertos:
const NW = Math.max(2, Math.min(10, os.cpus().length - 4));
const livres = [], fila = [], pend = new Map(); let seq = 0, lutas = 0;
for (let i = 0; i < NW; i++) {
  const w = new Worker(path.join(__dirname, 'trab.js'), { workerData: { save: SAVE } });
  w.on('message', m => { const p = pend.get(m.id); pend.delete(m.id); livres.push(w); m.err ? p.no(new Error(m.err)) : p.ok(m.out); bombear(); });
  w.on('error', e => { console.error('trabalhador caiu', e); process.exit(1); });
  livres.push(w);
}
function bombear() { while (livres.length && fila.length) livres.pop().postMessage(fila.shift()); }
function lutar(setup, stage, de, ate, base) {
  const ps = [];
  for (let i = de; i < ate; i += 8) {
    const seeds = []; for (let k = i; k < Math.min(ate, i + 8); k++) seeds.push(base + k * 7919);
    lutas += seeds.length;
    ps.push(new Promise((ok, no) => { const id = ++seq; pend.set(id, { ok, no }); fila.push({ id, setup, stage, seeds }); }));
  }
  bombear();
  return Promise.all(ps).then(x => x.flat());
}

const clone = o => JSON.parse(JSON.stringify(o));
function inicial() {
  const st = { party: S.party.slice(), heroes: {}, saiu: [], rf: {} };
  for (const id of st.party) { const h = H.get(id); st.heroes[id] = { ab: h.ab.slice(), eq: Object.fromEntries(SLOTS.map(s => [s, h.eq[s] || 0])), pt: h.pt || '' }; }
  return st;
}
function setup(st) {
  const s = { party: st.party, heroes: {}, rf: st.rf };
  for (const id of st.saiu) s.heroes[id] = { eq: Object.fromEntries(SLOTS.map(x => [x, 0])) };
  return Object.assign(s, { heroes: Object.assign(s.heroes, st.heroes) });
}
function comItem(st, iid) { if ((I.get(iid).rf || 0) < RF) st.rf[iid] = RF; }

let FARM = +opt('farm', 0), PUSH = +opt('push', 0), PUSH2 = 0;
const ponto = r => 0.5 * r.win + 0.5 * (1 - (r.bf || 0));
const med = v => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);
const xpm = v => v.reduce((a, r) => a + r.x, 0) / v.reduce((a, r) => a + r.d, 0) * 60 * Math.min(1, v.filter(r => r.win).length / v.length);
// Lutas acumuladas por candidato: subir de etapa só roda o que falta.
async function ate(c, [a, b, d], base) {
  const L = c.L[base] || (c.L[base] = { f: [], p: [], q: [] }), s = setup(c.st);
  const [x, y, z] = await Promise.all([lutar(s, FARM, L.f.length, a, base + 11), lutar(s, PUSH, L.p.length, b, base + 23), lutar(s, PUSH2, L.q.length, d, base + 37)]);
  L.f.push(...x); L.p.push(...y); L.q.push(...z);
}
// Ganho contra o time atual nas MESMAS sementes, com a margem de erro.
function ganho(c, ref, base) {
  const A = c.L[base], B = ref.L[base], n = A.p.length, m = A.q.length;
  const dp = A.p.map((r, k) => ponto(r) - ponto(B.p[k])), dq = A.q.map((r, k) => ponto(r) - ponto(B.q[k]));
  const farm = A.f.length ? xpm(A.f) / xpm(B.f.slice(0, A.f.length)) - 1 : 0, v = (x, u) => med(x.map(y => (y - u) ** 2)) / Math.max(1, x.length - 1);
  const p = med(dp), q = med(dq);
  return { g: farm + p + 0.5 * q, ep: Math.sqrt(v(dp, p) + 0.25 * v(dq, q)), farm, p, q, n, m };
}
const novo = (st, d, x = {}) => ({ st, d, L: {}, ...x });
const pct = x => (x >= 0 ? '+' : '') + (x * 100).toFixed(1) + '%';

//  4. atributo tem que servir à função. Medido em luta (pesos.js): DPS quer ataque e crítico, tanque defesa,
//     apoio suporte e defesa; suporte em DPS ou tanque vale 0. 20% de folga: sem ela, 3 de 35 trocas boas se perderiam.
const UTIL = { dps: ['atk', 'crit', 'as'], apoio: ['sup', 'def'], debuffer: ['atk', 'sup', 'as'], tank: ['def', 'as', 'sup'] };
const RFB = [0, .03, .06, .09, .13, .17, .22, .28, .36, .45]; let semUso = 0;
function serve(hid, iid, atual, rf) {
  const n = I.get(iid), o = I.get(atual), u = UTIL[AG[H.get(hid).a].fn]; if (!CORTES || !u || !n.st || !o || !o.st) return true;
  const val = (i, k) => ((i.st[k] || 0) * (1 + RFB[Math.max(i.rf || 0, rf[i.id] || 0, i === n ? RF : 0)]));
  return u.some(k => k in n.st && val(n, k) * 1.2 > val(o, k));
}
const DE_HOJE = inicial().heroes;
function opcoesItem(st, ids) {
  const out = [];
  for (const iid of ids) { const s = I.get(iid).s;
    for (const id of st.party) { const atual = st.heroes[id].eq[s]; if (atual === iid) continue;
      if (CORTES && atual && I.get(atual).r - I.get(iid).r >= 2) continue;
      if (!serve(id, iid, atual, st.rf)) { semUso++; continue; }
      const dono = st.party.find(o => st.heroes[o].eq[s] === iid), emUso = new Set(st.party.map(o => st.heroes[o].eq[s]));
      // Quem perde a peça fica com a que sai ou volta para a original dele, se estiver livre: sem isso a busca trava.
      const volta = dono && (DE_HOJE[dono] || { eq: {} }).eq[s], fica = dono ? [atual, ...(volta && volta !== iid && !emUso.has(volta) ? [volta] : [])] : [0];
      for (const f of fica) {
        const ap = z => { z.heroes[id].eq[s] = iid; if (dono) z.heroes[dono].eq[s] = f; comItem(z, iid); }, n = clone(st); ap(n);
        out.push(novo(n, `${AG[H.get(id).a].n} · ${SLOTN[s]}: sai ${nomeI(atual)}, entra ${nomeI(iid)}${dono ? ` (${AG[H.get(dono).a].n} fica com ${nomeI(f)})` : ''}`, { iid, mexe: [id + s, ...(dono ? [dono + s, 'i' + f] : [])], ap })); } } }
  return out;
}
// duplas: só estas (vaga > habilidades) em vez de todas; a melhor dupla é do personagem, não da cópia.
function opcoesHeroi(st, ids, duplas) {
  const out = [];
  const cabe = (hid, sai) => !CORTES || H.get(hid).r >= 5 || !COM_HISTORICO.has(AG[H.get(hid).a].n) || AG[H.get(hid).a].fn === AG[H.get(sai).a].fn;
  for (const hid of ids) { const a = H.get(hid).a, n = AG[a].ab.length; if (st.party.includes(hid)) continue;
    const igual = st.party.find(p => H.get(p).a === a); // a equipe só aceita um de cada personagem
    for (const sai of igual ? [igual] : st.party.filter(p => cabe(hid, p))) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { if (i === j || (CORTES && !duplas && i > j) || (duplas && !duplas.has(a + '>' + sai + '>' + i + j))) continue;
      const z = clone(st); z.party[z.party.indexOf(sai)] = hid; z.heroes[hid] = { ab: [i, j], eq: z.heroes[sai].eq, pt: z.heroes[sai].pt }; delete z.heroes[sai];
      z.saiu = z.saiu.filter(x => x !== hid).concat(sai);
      out.push(novo(z, `${nomeH(hid)} no lugar de ${nomeH(sai)}, com ${AG[a].ab[i]} + ${AG[a].ab[j]}`, { hid, dupla: a + '>' + sai + '>' + i + j })); } }
  return out;
}
// Habilidades de quem já está no time: todas as duplas, nas duas ordens.
function opcoesHab(st) {
  const out = [];
  for (const id of st.party) { const ab = AG[H.get(id).a].ab, hoje = st.heroes[id].ab;
    for (let i = 0; i < ab.length; i++) for (let j = 0; j < ab.length; j++) { if (i === j || (hoje[0] === i && hoje[1] === j)) continue;
      const ap = z => { z.heroes[id].ab = [i, j]; }, z = clone(st); ap(z);
      out.push(novo(z, `${nomeH(id)}: habilidades ${ab[i]} + ${ab[j]}`, { mexe: [id + 'ab'], ap })); } }
  return out;
}
// Herói pior em tudo que outro igual (raridade e os 6 atributos) nunca entra: sai sem gastar luta.
function semDominados(ids) {
  const fora = new Map(), melhor = (x, y) => x.a === y.a && x.r >= y.r && x.b.every((v, k) => v >= y.b[k]) && (x.r > y.r || x.b.some((v, k) => v > y.b[k]) || x.id < y.id);
  for (const id of ids) { const y = H.get(id), m = S.heroes.find(x => x.id !== id && melhor(x, y)); if (m) fora.set(id, m.id); }
  return { ids: ids.filter(i => !fora.has(i)), fora };
}

const EI = CHEIO ? [[8, 48, 16]] : [[1, 4, 2], [3, 16, 6], [8, 48, 16]], EH = [[0, 0, 2], ...EI], CONF = [14, 160, 64];
// A 1ª passada usa cada dupla numa ordem só; aqui os finalistas ganham a ordem invertida para comparar.
function invertidas(v) {
  return v.map(c => { const z = clone(c.st); z.heroes[c.hid].ab.reverse(); const [i, j] = z.heroes[c.hid].ab;
    return novo(z, c.d.replace(/, com .*/, `, com ${AG[H.get(c.hid).a].ab[i]} + ${AG[H.get(c.hid).a].ab[j]}`), { hid: c.hid, dupla: c.dupla.replace(/\d+$/, '' + i + j) }); });
}
// Com porHeroi, cada herói do time segue com as suas melhores opções: sem isso, as finalistas viram variações de um só.
async function etapas(ref, ops, rot, E = EI, porHeroi = null) {
  let v = ops;
  for (let e = 0; e < E.length; e++) {
    await Promise.all([ref, ...v].map(c => ate(c, E[e], 0)));
    for (const c of v) { c.r = ganho(c, ref, 0); c.etapa = e; }
    v.sort((a, b) => b.r.g - a.r.g);
    console.log(`  ${rot} etapa ${e + 1}: ${v.length} opções, melhor ${pct(v[0].r.g)} (${seg()})`);
    if (porHeroi && e < E.length - 1) { const n = new Map(); v = v.filter(c => { const k = c.mexe[0], x = (n.get(k) || 0) + 1; n.set(k, x); return x <= porHeroi[e]; }); }
    else if (e < E.length - 1) v = v.slice(0, e < E.length - 2 ? Math.max(20, Math.ceil(v.length * 0.25)) : 8);
    if (CORTES && e === E.length - 3 && v[0].hid && !v[0].fix) { const x = invertidas(v); v = v.concat(x); }
  }
  return v;
}
async function confirmar(ref, c, N = CONF) {
  const b = 100000 + 1000003 * (++confirmar.n); // sementes nunca usadas na escolha
  await Promise.all([ate(ref, N, b), ate(c, N, b)]);
  const r = ganho(c, ref, b); r.ok = r.g > Math.max(0.012, 2 * r.ep); return r;
}
confirmar.n = 0;

(async () => {
  let atual = novo(inicial(), 'hoje');
  const s0 = setup(atual.st), mx = S.prog.max, base9 = x => Math.floor(x / 10) * 10 + 9;
  if (!FARM) { const fs9 = [110, 100, 90, 80, 70, 60].map(d => base9(mx - d - 1))  .filter(x => x > 0); if (!fs9.length) fs9.push(Math.max(0, mx - 1)); // conta nova: ainda não há 60 fases para trás
    const r = await Promise.all(fs9.map(async f => xpm(await lutar(s0, f, 0, 6, 5)) * g.ev(`typeof xpFrontMul==='function'?xpFrontMul(${f},${mx}):1`))); FARM = fs9[r.indexOf(Math.max(...r))]; }
  if (!PUSH) { const bs = [-30, -20, -10, 0, 10, 20, 30, 40].map(d => base9(mx + d - 1)).filter(x => x > 0);
    const r = await Promise.all(bs.map(async f => med((await lutar(s0, f, 0, 16, 5)).map(x => x.win)))); let k = 0; r.forEach((w, i) => { if (Math.abs(w - .5) < Math.abs(r[k] - .5)) k = i; }); PUSH = bs[k]; }
  PUSH2 = PUSH + 10;
  console.log(`Nível ${NIV} para todos · farm ${FARM} · chefes ${PUSH} e ${PUSH2} · peças testadas no mínimo a +${RF} (${seg()})`);
  const pega = (v, nv, todos) => (v === 'novos' ? nv : v === 'todos' ? todos : v === 'nada' ? [] : v.split(',').map(Number));
  const livre = i => !i.eq;
  // Raridade baixa nem luta: item Épico+ e herói no máximo 1 degrau abaixo do mais fraco do time. --minr muda; id pedido na mão sempre testa.
  const usadosEq = S.items.filter(i => S.party.includes(i.eq));
  // Conta nova: com peça fraca ou espaço vazio no time, até item Comum pode ajudar.
  const piorPeca = Math.min(3, ...S.party.flatMap(p => SLOTS.map(s => { const i = I.get(H.get(p).eq[s]); return i ? i.r : 0; })));
  const minI = +opt('minr', CORTES ? piorPeca : 0), minH = +opt('minr', CORTES ? Math.max(0, Math.min(...S.party.map(p => H.get(p).r)) - 1) : 0);
  const fraco = { i: [], h: [] }, filtra = (ids, M, min, f, v) => (/^[\d,]+$/.test(v) ? ids : ids.filter(i => M.get(i).r >= min || (f.push(i), false)));
  let itens = new Set(pega(opt('itens', 'novos'), S.items.filter(i => i.nw && livre(i)).map(i => i.id), S.items.filter(livre).map(i => i.id)));
  let pedidos = pega(opt('herois', 'novos'), S.heroes.filter(h => h.nw && !S.party.includes(h.id)).map(h => h.id), S.heroes.filter(h => !S.party.includes(h.id)).map(h => h.id));
  for (const i of itens) if (!I.get(i)) throw new Error('item não está no save: ' + i);
  for (const h of pedidos) if (!H.get(h)) throw new Error('herói não está no save: ' + h);
  itens = new Set(filtra([...itens], I, minI, fraco.i, opt('itens', 'novos'))); pedidos = filtra(pedidos, H, minH, fraco.h, opt('herois', 'novos'));
  console.log(`Sem teste por raridade baixa: ${fraco.i.length} itens (abaixo de ${RAR[minI]}) e ${fraco.h.length} heróis (abaixo de ${RAR[minH]})`);
  const { ids: herois, fora } = semDominados(pedidos);
  console.log(`${itens.size} itens · ${pedidos.length} heróis (${fora.size} descartados: já existe outro igual melhor em tudo)`);
  const feitas = [], visto = new Map();
  const anota = (ops, chave) => { for (const c of ops) if (c.r) { const k = c[chave], o = visto.get(chave + k); if (!o || c.etapa > o.etapa || (c.etapa === o.etapa && c.r.g > o.r.g)) visto.set(chave + k, c); } };

  // Antes dos heróis e de novo depois deles: a dupla certa vale mais que muita peça, e muda conforme o time.
  const acertarHab = async rot => {
    if (MERCADO) return;
    let vivas = null;
    // Só novidades: uma volta, para responder rápido. A mochila inteira faz duas, a segunda com mais lutas e menos opções: é onde o chefe seguinte se decide.
    const voltas = opt('itens', 'novos') === 'novos' ? 1 : 2;
    for (let volta = 1; volta <= voltas; volta++) {
      // Da 2ª volta em diante só as duplas que não foram mal na 1ª: metade do tempo, mesmo resultado.
      const ops = opcoesHab(atual.st).filter(c => !vivas || vivas.has(c.d)); if (!ops.length) break;
      const top = await etapas(atual, ops, `${rot} volta ${volta}`, volta === 1 ? [[1, 8, 4], [3, 20, 10], [6, 48, 20]] : [[2, 14, 14], [4, 32, 32], [8, 64, 64]], volta === 1 ? [5, 2] : [4, 2]);
      if (!vivas) vivas = new Set(ops.filter(c => c.etapa >= 1 || c.r.g > -0.05).map(c => c.d));
      const boas = top.filter(c => c.r.g > 0.012); if (!boas.length) break;
      const pac = clone(atual.st), usa = new Set(), ds = [];
      for (const c of boas) { if (usa.has(c.mexe[0])) continue; usa.add(c.mexe[0]); c.ap(pac); ds.push(c); }
      const tent = [...(ds.length > 1 ? [novo(pac, ds.map(c => c.d).join('\n    '), { pac: ds })] : []), ...boas.slice(0, 3)];
      let ok = false;
      for (const c of tent) { const r = await confirmar(atual, c);
        console.log(`  ${r.ok ? 'ENTRA' : 'não confirmou'}: ${c.d} (${pct(r.g)} ± ${(r.ep * 100).toFixed(1)}) (${seg()})`);
        if (r.ok) { feitas.push({ d: c.d, r }); atual = novo(c.st, 'habilidades'); ok = true; break; } }
      if (!ok) break;
    }
  };
  await acertarHab('habilidades');
  let entrouHeroi = false;
  // Conta nova troca vários heróis de uma vez: repete enquanto um herói novo ainda ajudar.
  for (let vez = 1, fila = herois; vez <= 3 && fila.length; vez++) {
    const herois = fila; fila = [];
    // A cópia mais forte de cada personagem testa todas as duplas; as outras só as 3 melhores dela.
    const forca = h => h.r * 100 + med(h.b), porA = new Map();
    for (const id of herois) { const h = H.get(id), m = porA.get(h.a); if (!m || forca(h) > forca(H.get(m))) porA.set(h.a, id); }
    const chefes = [...porA.values()], resto = herois.filter(i => !chefes.includes(i));
    const ops = opcoesHeroi(atual.st, chefes); let top = await etapas(atual, ops, 'heróis', EH); anota(ops, 'hid');
    if (resto.length) { const boas = new Set();
      for (const a of porA.keys()) ops.filter(c => H.get(c.hid).a === a).sort((x, y) => y.etapa - x.etapa || y.r.g - x.r.g).slice(0, 3).forEach(c => boas.add(c.dupla));
      const o2 = opcoesHeroi(atual.st, resto, boas); if (o2.length) { const t2 = await etapas(atual, o2, 'outras cópias'); anota(o2, 'hid'); top = top.concat(t2).sort((x, y) => y.r.g - x.r.g); } }
    for (const c of top.filter(c => c.r.g > 0.012).slice(0, 3)) { const r = await confirmar(atual, c);
      console.log(`  ${r.ok ? 'ENTRA' : 'não confirmou'}: ${c.d} (${pct(r.g)} ± ${(r.ep * 100).toFixed(1)})`);
      if (r.ok) { feitas.push({ d: c.d, r }); atual = novo(c.st, 'com herói'); entrouHeroi = true;
        fila = herois.filter(i => !atual.st.party.includes(i) && (ops.some(x => x.hid === i && (x.etapa >= 1 || x.r.g > 0)) || top.some(x => x.hid === i))); break; } }
  }
  if (entrouHeroi && opt('itens', 'novos') !== 'novos') await acertarHab('habilidades do time novo');
  const cand = new Set(itens);
  for (let volta = 1; volta <= 4 && cand.size; volta++) {
    const ops = opcoesItem(atual.st, [...cand].filter(i => !atual.st.party.some(p => Object.values(atual.st.heroes[p].eq).includes(i)) || volta > 1)); if (!ops.length) break;
    if (volta === 1) console.log(`  ${semUso} combinações peça × herói sem teste: atributos não servem à função`);
    const top = await etapas(atual, ops, `itens volta ${volta}`); if (volta === 1) anota(ops, 'iid');
    const boas = top.filter(c => c.r.g > Math.max(0.012, c.r.ep)); if (!boas.length) break;
    // Junta as trocas que não disputam o mesmo espaço nem a mesma peça; se o pacote não confirmar, tenta uma a uma.
    const pac = clone(atual.st), usa = new Set(), ds = [];
    for (const c of boas) { const k = [...c.mexe, 'i' + c.iid]; if (k.some(x => usa.has(x))) continue; k.forEach(x => usa.add(x)); c.ap(pac); ds.push(c); }
    const tent = [...(ds.length > 1 ? [novo(pac, ds.map(c => c.d).join('\n    '), { pac: ds })] : []), ...boas.slice(0, 3)];
    let ok = false;
    for (const c of tent) { const r = await confirmar(atual, c);
      console.log(`  ${r.ok ? 'ENTRA' : 'não confirmou'}: ${c.pac ? 'pacote de ' + c.pac.length : c.d} (${pct(r.g)} ± ${(r.ep * 100).toFixed(1)}) (${seg()})`);
      if (r.ok) { const antes = atual.st; atual = novo(c.st, 'novo'); feitas.push({ d: c.d, r }); ok = true;
        for (const p of atual.st.party) for (const s of SLOTS) { const v = (antes.heroes[p] || { eq: {} }).eq[s]; if (v && v !== atual.st.heroes[p].eq[s]) cand.add(v); } break; } }
    if (!ok) break;
    // Próxima volta: o que passou da 1ª etapa agora (em qualquer herói) e o que acabou de sair do time.
    const vivos = new Set(ops.filter(c => c.etapa >= 1 || c.r.g > 0).map(c => c.iid)); for (const i of [...cand]) if (!vivos.has(i) && ops.some(c => c.iid === i)) cand.delete(i);
  }
  // Acabamento: só as peças que entraram, em cada herói, já com mais lutas. É o que acerta QUEM usa cada peça.
  for (let k = 1; k <= 4 && feitas.length; k++) {
    const entrou = atual.st.party.flatMap(p => SLOTS.map(s => [p, s, atual.st.heroes[p].eq[s]])).filter(([p, s, i]) => i && !Object.values(DE_HOJE).some(h => h.eq[s] === i)).map(x => x[2]);
    const ops = opcoesItem(atual.st, entrou); if (!ops.length) break;
    const top = await etapas(atual, ops, `acabamento ${k}`, [[3, 16, 6], [8, 64, 32]]); const c = top[0]; if (c.r.g <= 0.012) break;
    let r = null, v = null; for (const x of top.slice(0, 3)) { if (x.r.g <= 0.012) break; r = await confirmar(atual, x, [14, 240, 96]); if (r.ok) { v = x; break; } }
    if (!v) break; console.log(`  MELHOR ASSIM: ${v.d} (${pct(r.g)} ± ${(r.ep * 100).toFixed(1)}) (${seg()})`); atual = novo(v.st, 'acabado');
  }
  // Revisão: cada troca tem que se pagar no time final. Se desfazer não piora, desfaz (poupa também o refino).
  const orig = inicial().heroes;
  for (let k = 0; k < 4 && feitas.length; k++) {
    const ops = [];
    for (const p of atual.st.party) for (const s of SLOTS) { if (!orig[p]) continue; const o = orig[p].eq[s], c = atual.st.heroes[p].eq[s]; if (o === c || !o) continue;
      const z = clone(atual.st), dono = z.party.find(q => z.heroes[q].eq[s] === o); z.heroes[p].eq[s] = o; if (dono) z.heroes[dono].eq[s] = c;
      ops.push(novo(z, `${AG[H.get(p).a].n} · ${SLOTN[s]}: fica ${nomeI(o)}`)); }
    for (const p of atual.st.party) { if (!orig[p] || orig[p].ab.join() === atual.st.heroes[p].ab.join()) continue;
      const z = clone(atual.st); z.heroes[p].ab = orig[p].ab.slice(); ops.push(novo(z, `${AG[H.get(p).a].n}: ficam as habilidades de hoje`)); }
    if (!ops.length) break;
    atual.L = {}; await Promise.all([atual, ...ops].map(c => ate(c, [6, 72, 32], 500000 + k * 7))); for (const c of ops) c.r = ganho(c, atual, 500000 + k * 7);
    ops.sort((a, b) => b.r.g - a.r.g); console.log(`  revisão ${k + 1}: ${ops.length} trocas, desfazer a pior dá ${pct(ops[0].r.g)} (${seg()})`);
    if (ops[0].r.g < -0.5 * ops[0].r.ep) break;
    console.log('    DESFEITA: ' + ops[0].d); atual = novo(ops[0].st, 'revisto');
  }
  const ini = novo(inicial(), 'hoje'); await Promise.all([ate(ini, CONF, 77), ate(atual, CONF, 77)]);
  const li = c => { const L = c.L[77]; return `farm ${xpm(L.f).toFixed(0)} XP/min · chefe ${PUSH}: ${(med(L.p.map(r => r.win)) * 100).toFixed(0)}% · chefe ${PUSH2}: ${(med(L.q.map(r => r.win)) * 100).toFixed(0)}%`; };
  console.log(`\nHOJE    ${li(ini)}\nDEPOIS  ${li(atual)}\n\nTROCAS${feitas.length ? '' : ': nenhuma, o time de hoje continua melhor'}`);
  // Os mesmos textos vão para a tela e para o arquivo que o MithHub mostra.
  const passos = [], fora2 = [], passo = x => { passos.push(x); console.log('  - ' + x); };
  // Pelo time final, vaga a vaga: um herói que entrou e depois saiu não aparece.
  const duplaDe = p => atual.st.heroes[p].ab.map(k => AG[H.get(p).a].ab[k]).join(' + ');
  atual.st.party.forEach((p, k) => { if (p !== S.party[k]) passo(`${nomeH(p)} no lugar de ${nomeH(S.party[k])}, com ${duplaDe(p)}`); });
  for (const p of atual.st.party) if (orig[p] && orig[p].ab.join() !== atual.st.heroes[p].ab.join()) passo(`${AG[H.get(p).a].n}: habilidades ${duplaDe(p)}`);
  for (const p of atual.st.party) for (const s of SLOTS) { const sai = S.party[atual.st.party.indexOf(p)], o = (orig[p] || orig[sai] || { eq: {} }).eq[s], c = atual.st.heroes[p].eq[s]; if (o !== c) passo(`${AG[H.get(p).a].n} · ${SLOTN[s]}: sai ${nomeI(o)}, entra ${nomeI(c)}`); }
  for (const p of atual.st.party) for (const s of SLOTS) { const i = atual.st.heroes[p].eq[s]; if (atual.st.rf[i]) passo(`refinar ${nomeI(i)} até +${RF}`); }
  console.log('\nNÃO ENTRARAM (melhor uso medido; negativo = piora o time)');
  const usados = new Set(atual.st.party.flatMap(p => [p, ...Object.values(atual.st.heroes[p].eq)]));
  [...visto].filter(([k]) => !usados.has(+k.slice(3))).map(([, c]) => c).sort((a, b) => b.r.g - a.r.g).forEach(c => { const nm = c.hid ? nomeH(c.hid) : nomeI(c.iid); fora2.push(`${nm}: ${pct(c.r.g)}`); console.log(`  ${pct(c.r.g).padStart(7)} (${c.r.n + c.r.m} lutas de chefe) ${nm}`); });
  for (const [id, m] of fora) console.log(`  pior em tudo que ${nomeH(m)}: ${nomeH(id)}`);
  const placar = c => { const L = c.L[77]; return { farm: Math.round(xpm(L.f)), chefe: med(L.p.map(r => r.win)), chefe2: med(L.q.map(r => r.win)) }; };
  // O teste iguala os níveis; aqui os dois times lutam com o nível que cada herói tem hoje.
  let agora = null;
  if (NIVEL_REAL.size && atual.st.party.some(p => NIVEL_REAL.get(p) < NIV)) {
    const real = st => { const z = clone(st); for (const p of z.party) z.heroes[p].lv = NIVEL_REAL.get(p); return novo(z, 'nível de hoje'); };
    const a = real(ini.st), b = real(atual.st); await Promise.all([ate(a, [8, 48, 16], 77), ate(b, [8, 48, 16], 77)]);
    agora = { hoje: placar(a), depois: placar(b), baixos: atual.st.party.filter(p => NIVEL_REAL.get(p) < NIV && !S.party.includes(p)).map(p => `${AG[H.get(p).a].n} (nível ${NIVEL_REAL.get(p)})`) };
    console.log(`\nNO NÍVEL DE HOJE  antes ${JSON.stringify(agora.hoje)}  depois ${JSON.stringify(agora.depois)}  ${agora.baixos.join(', ')}`);
  }
  // Cada herói que entrou contra quem saiu: quanto rende no mesmo nível e a partir de qual nível já ganha do de hoje.
  const duelos = [];
  for (const [k, p] of atual.st.party.entries()) { const sai = S.party[k]; if (p === sai || !H.get(sai) || atual.st.party.includes(sai)) continue;
    const semEle = clone(atual.st); semEle.party[k] = sai; semEle.heroes[sai] = { ...clone(atual.st.heroes[p]), ab: orig[sai].ab.slice() }; delete semEle.heroes[p];
    semEle.saiu = (semEle.saiu || []).filter(x => x !== sai).concat(p);
    const M = [6, 48, 20], velho = novo(semEle, 'quem saiu'), igual = novo(atual.st, 'quem entrou'); await Promise.all([ate(velho, M, 88), ate(igual, M, 88)]);
    const d = { entra: nomeH(p), sai: nomeH(sai), nivelEntra: NIVEL_REAL.get(p) || 1, nivelSai: NIVEL_REAL.get(sai) || 1, melhor: ganho(igual, velho, 88).g, aPartir: null };
    if (d.nivelEntra < d.nivelSai) {
      const com = (st, id, lv) => { const z = clone(st); for (const q of z.party) z.heroes[q].lv = Math.max(1, NIVEL_REAL.get(q) || 1); z.heroes[id].lv = lv; return novo(z, 'nível ' + lv); };
      const passo = Math.max(1, Math.ceil((d.nivelSai - d.nivelEntra) / 5)), niveis = []; for (let n = d.nivelEntra; n < d.nivelSai; n += passo) niveis.push(n); niveis.push(d.nivelSai);
      const ref = com(semEle, sai, d.nivelSai), ops = niveis.map(n => com(atual.st, p, n)); await Promise.all([ref, ...ops].map(c => ate(c, [3, 24, 12], 99)));
      // O primeiro nível de onde em diante ele não perde mais: um acerto solto no meio é sorte.
      const g = ops.map(c => ganho(c, ref, 99).g); let i = g.length; while (i > 0 && g[i - 1] >= 0) i--; d.aPartir = i < g.length ? niveis[i] : null;
    }
    duelos.push(d); console.log(`  ${d.entra} x ${d.sai}: ${pct(d.melhor)} no mesmo nível; hoje nível ${d.nivelEntra} x ${d.nivelSai}; ganha a partir do ${d.aPartir ?? '-'} (${seg()})`);
  }
  const texto = JSON.stringify({ duelos, agora, hoje: placar(ini), depois: placar(atual), passos, fora: fora2, save: ORIG, nivel: NIV, farm: FARM, push: PUSH, push2: PUSH2, trocas: feitas.map(f => f.d), estado: atual.st, ranking: [...visto.values()].map(c => ({ id: c.iid || c.hid, d: c.d, ...c.r })) }, null, 1);
  fs.writeFileSync(opt('saida'), texto);
  console.log(`\n${lutas} lutas em ${seg()}`);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
