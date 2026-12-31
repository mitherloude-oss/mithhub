'use strict';
// "Ciclo de apoios": o apoio do time vira EXP do DPS (Transferência de 30%) e um igual, nível 1, entra na vaga com as peças dele.
// Compara três caminhos com o time de hoje, no nível real: não gastar ninguém, gastar os dois mais altos uma vez, ou repetir todo dia até o DPS
// chegar em PARA. Sem parar, perde: perto do nível 450 cada nível custa uns 4% a mais, e o apoio treinado já faz de 35% a 45% do dano (30/12, quatro contas).
// Todos os caminhos são medidos nos MESMOS dias, com a média do ritmo entre duas medidas: com listas diferentes, o ciclo aparecia com o dobro do ganho.
// --outras arquivo: peças de EXP paradas nas outras contas, só para dizer se uma delas fecha o teto.
const { Worker } = require('worker_threads'); const os = require('os'), fs = require('fs'), path = require('path');
const { abrir } = require('./sim'), { atributos, SLOTS } = require('./distribuir');
const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const ORIG = path.resolve(args[0]), T0 = Date.now(), S = JSON.parse(fs.readFileSync(ORIG, 'utf8'));
const PARA = +opt('para', 400), DIAS = [...Array.from({ length: 15 }, (_, i) => i), 15, 20, 25, 30], MARCOS = [7, 15, 30], DIA = 1440, PARTE = .3, ITEM = 'xp30';
// O igual que entra: Épico, com o menor potencial que o hub aceita (`least`). Com 60 a tela prometia mais do que uma cópia comum dá, e com 40 o ciclo já perde:
// o potencial pesa, a raridade quase não. O nível dele começa do zero.
const TROCA = { r: +opt('raridade', 3), pot: +opt('potencial', 55) };
const NOVO = 900000000, time = S.party.filter(id => S.heroes.some(h => h.id === id));
const temp = new Map(); for (const id of time) { const h = S.heroes.find(x => x.id === id); temp.set(id, NOVO + id); S.heroes.push({ ...h, id: NOVO + id, r: Math.min(TROCA.r, 6), b: (h.b || []).map(() => TROCA.pot), lv: 1, xp: 0, txp: 0, eq: {}, pt: '', vs: undefined, lk: undefined }); }
const SAVE = path.join(os.tmpdir(), `ciclo-${process.pid}.json`); fs.writeFileSync(SAVE, JSON.stringify(S)); process.on('exit', () => fs.rmSync(SAVE, { force: true }));
const g = abrir(SAVE), H = new Map(S.heroes.map(h => [h.id, h])), FN = JSON.parse(g.ev('JSON.stringify(AGENTS.map(a=>a.role))')), NOME = JSON.parse(g.ev('JSON.stringify(AGENTS.map(a=>a.name))'));
const NW = Math.max(1, Math.min(8, Math.floor(os.cpus().length / 2))), livres = [], fila = [], pend = new Map(); let seq = 0, lutas = 0;
for (let i = 0; i < NW; i++) { const w = new Worker(path.join(__dirname, 'trab.js'), { workerData: { save: SAVE } }); livres.push(w);
  w.on('message', m => { const p = pend.get(m.id); pend.delete(m.id); livres.push(w); m.err ? p.no(new Error(m.err)) : p.ok(m.out); andar(); }); w.on('error', e => { console.error(e); process.exit(1); }); }
function andar() { while (livres.length && fila.length) livres.pop().postMessage(fila.shift()); }
function lutar(setup, stage, de, ate) { const ps = []; lutas += Math.max(0, ate - de);
  for (let i = de; i < ate; i += 4) { const seeds = []; for (let k = i; k < Math.min(ate, i + 4); k++) seeds.push(5501 + stage + k * 7919); ps.push(new Promise((ok, no) => { const id = ++seq; pend.set(id, { ok, no }); fila.push({ id, setup, stage, seeds }); })); }
  andar(); return Promise.all(ps).then(v => v.flat()); }
const total = h => { g.ctx.__h = { r: h.r, lv: h.lv || 1, xp: h.xp || 0, txp: h.txp || 0 }; return g.ev('heroTotXp(__h)'); };
const nivel = (id, x) => { g.ctx.__h = { r: H.get(id).r, lv: 1, xp: 0, txp: 0 }; g.ctx.__x = x / 40; g.ev('for(let k=0;k<40;k++)addHeroXp(__h,__x)'); return g.ctx.__h.lv; };
const frente = (f, F) => g.ev(`typeof xpFrontMul==='function'?xpFrontMul(${f},${F}):1`), vit = v => v.reduce((a, r) => a + r.win, 0) / (v.length || 1);
const VIP = +S.vipEnd > Date.now() ? +g.ev("typeof VIP==='object'&&VIP.XP||1") || 1 : 1;

/** Um caminho: quem está em cada vaga, a EXP de cada um e a fronteira. */
const novo = () => ({ party: S.party.map(id => (H.has(id) ? id : 0)), X: new Map(time.map(id => [id, total(H.get(id))])), veste: new Map(time.map(id => { const h = H.get(id); return [id, { ab: h.ab, eq: h.eq, pt: h.pt || '' }]; })), F: S.prog.max, centro: null });
const setupDe = c => ({ party: c.party, heroes: Object.fromEntries(c.party.filter(Boolean).map(id => [id, { ...c.veste.get(id), lv: nivel(id, c.X.get(id)) }])) });
/** EXP por minuto na melhor fase. A fronteira só sobe quando isso não corta a EXP, porque ela não volta. O desconto tem piso de 30%: sem olhar longe, a busca parava numa fase baixa. */
async function medir(c, chefe) {
  const st = setupDe(c), R = new Map(), roda = async (fs_, n) => { await Promise.all([...new Set(fs_)].filter(f => f >= 9).map(async f => { const r = R.get(f) || []; if (r.length < n) { r.push(...await lutar(st, f, r.length, n)); R.set(f, r); } })); };
  const bruto = f => { const r = R.get(f); return !r || vit(r) < .6 ? 0 : r.reduce((a, x) => a + (x.win ? x.x : 0), 0) / r.reduce((a, x) => a + x.d, 0) * 60 * VIP; };
  const melhor = F => [...R.keys()].filter(f => f <= F).map(f => ({ f, x: bruto(f) * frente(f, F) })).sort((a, b) => b.x - a.x)[0] || { f: Math.max(9, F), x: 0 }, topo = Math.max(9, Math.floor((c.F - 9) / 10) * 10 + 9);
  if (c.centro === null) await roda(Array.from({ length: 13 }, (_, k) => topo - k * 20), 4); else await roda([0, 40, 80, 120].map(d => topo - d).concat(c.centro), 6);
  c.centro = melhor(c.F).x > 0 ? melhor(c.F).f : Math.max(9, topo - 240);
  let m; for (let k = 0; k < 12; k++) { await roda([-20, -10, 0, 10, 20].map(d => c.centro + d).filter(f => f <= c.F), 8); m = melhor(c.F); if (!m.x) { if (c.centro <= 9) break; c.centro = Math.max(9, c.centro - 40); continue; } if (m.f === c.centro) break; c.centro = m.f; }
  await roda([m.f - 10, m.f, m.f + 10].filter(f => f <= c.F), 20); m = melhor(c.F);
  if (m.x && m.f >= topo - 20) for (let k = 0, F = topo; k < 8; k++, F += 10) { await roda([F, F + 10], 12); if (vit(R.get(F)) < .75) break; const z = melhor(F + 10); if (z.x < m.x) break; m = z; c.F = Math.max(c.F, F + 10); }
  c.centro = m.f; let ultimo = 0; if (chefe) for (let b = Math.floor(m.f / 10) * 10 + 9, k = 0; k < 40; k++, b += 10) { await roda([b], 12); if (vit(R.get(b)) < .5) break; ultimo = b; }
  const D = {}; for (const r of R.get(m.f) || []) for (const h of r.her || []) D[h.n] = (D[h.n] || 0) + h.dmg + (h.dot || 0);
  return { xp: m.x, fase: m.f, chefe: ultimo, dano: D };
}

const X = JSON.parse(g.ev("JSON.stringify({f:typeof XFER==='undefined'?{}:XFER,o:typeof XFER_GOLD==='undefined'?{}:XFER_GOLD})")), loja = X.o[ITEM] || { p: 0, day: 0 };
const hojeBR = new Date(Date.now() - 3 * 36e5).toISOString().slice(0, 10), comprado = S.xpBuy && S.xpBuy.d === hojeBR ? +S.xpBuy[ITEM] || 0 : 0;
const porque = h => (h.fixo ? 'fixo' : h.lk ? 'cadeado' : h.br ? 'brilhante' : h.r >= 7 ? 'divino' : h.ex ? 'expedicao' : '');

async function caminho(id, dps, ate, h0) {
  const c = novo(), saida = [], agenda = []; let bolsa = Math.floor(+(S.cons || {})[ITEM] || 0), ouro = +S.gold || 0, gasto = 0, farm = 0, trocas = 0, passou = 0, ritmo = 0, antes = 0;
  for (const dia of DIAS) {
    // Ritmo previsto, medido e só então a média dos dois: o nível de hoje depende da EXP que acabou de entrar.
    const dt = (dia - antes) * DIA, base = new Map(c.X); for (const h of c.party) if (h) c.X.set(h, base.get(h) + ritmo * dt);
    let m = dia === 0 ? h0 : await medir(c, MARCOS.includes(dia)); if (dia === 0) { c.F = h0.F; c.centro = h0.fase; }
    const media = dia ? (ritmo + m.xp) / 2 * dt : 0; for (const h of c.party) if (h && dia) c.X.set(h, base.get(h) + media); farm += media; antes = dia; ritmo = m.xp;
    if (MARCOS.includes(dia)) saida.push({ dia, nivel: nivel(dps, c.X.get(dps)), farm: Math.round(farm), xp: Math.round(m.xp), chefe: m.chefe });
    if (ate && Number.isInteger(dia) && dia < 15 && (id === 'ciclo' || dia === 0)) { const de = []; bolsa = Math.max(bolsa, 0);
      for (let n = 0, comprar = Math.max(0, loja.day - (dia === 0 ? comprado : 0)); n < 2; n++) {
        const v = c.party.filter(h => h && h !== dps && !porque(H.get(h))).sort((a, b) => c.X.get(b) - c.X.get(a))[0]; if (!v || nivel(dps, c.X.get(dps)) >= ate) break;
        const q = c.X.get(v) * PARTE; if (q < ritmo * DIA * .25) break; if (bolsa > 0) bolsa--; else if (comprar > 0 && ouro >= loja.p) { comprar--; ouro -= loja.p; gasto += loja.p; } else break;
        const dono = v >= NOVO ? v - NOVO : v, t = temp.get(dono); c.X.set(dps, c.X.get(dps) + q); passou += q; trocas++; de.push(dono);
        const roupa = c.veste.get(v); c.veste.set(t, roupa); c.party = c.party.map(h => (h === v ? t : h)); c.X.set(t, 0); }
      if (de.length) { agenda.push({ dia, de }); m = await medir(c, false); ritmo = m.xp; } }
  }
  return { id, dias: saida, trocas, ouro: gasto, passou: Math.round(passou), agenda };
}

/** Bônus de EXP do time: no jogo só vale o herói com mais, até um teto, e o pet com mais, por fora. */
async function bonus() {
  const vale = i => { const a = atributos(i, 0); return a.xpGain || 0; }, eqDe = id => H.get(id).eq || {}, itens = new Map(S.items.map(i => [i.id, i])), soma = eq => SLOTS.reduce((a, s) => a + (itens.has(eq[s]) ? vale(itens.get(eq[s])) : 0), 0);
  const teto = +g.ev("typeof xpIdolOf==='function'?xpIdolOf([9]):0") || 0; if (!teto) return null;
  const deles = time.map(id => ({ id, v: soma(eqDe(id)) })).sort((a, b) => b.v - a.v), hoje = Math.min(teto, deles[0].v), pets = Object.entries(S.pets || {}).filter(([, p]) => (p.ln || []).includes('xp')).map(([key, p]) => { g.ctx.__p = p; return { key, v: +g.ev("typeof petVal==='function'?petVal('xp',__p):0") || 0 }; }).sort((a, b) => b.v - a.v);
  const noTime = new Set(time.map(id => H.get(id).pt).filter(Boolean)), petHoje = Math.max(0, ...pets.filter(p => noTime.has(p.key)).map(p => p.v)), pet = pets[0] && pets[0].v > petHoje + 1e-6 ? pets[0] : null;
  // Junta num só apoio a melhor peça de EXP de cada vaga, as próprias que estão no time ou soltas. Quem perde a peça fica com a que sai.
  const donoFora = new Set(S.heroes.filter(h => !time.includes(h.id) && h.id < NOVO).flatMap(h => Object.values(h.eq || {}))), pecas = S.items.filter(i => vale(i) > 0 && !donoFora.has(i.id)), fora = opt('outras') ? JSON.parse(fs.readFileSync(opt('outras'), 'utf8')) : [];
  const junta = (id, mais = []) => { const eq = { ...eqDe(id) }; for (const s of SLOTS) for (const i of [...pecas, ...mais].filter(i => i.s === s).sort((a, b) => vale(b) - vale(a)).slice(0, 1)) if (vale(i) > (itens.has(eq[s]) ? vale(itens.get(eq[s])) : 0)) eq[s] = i.id; return eq; };
  const valor = (eq, mais = []) => { const M = new Map([...itens, ...mais.map(i => [i.id, i])]); return SLOTS.reduce((a, s) => a + (M.has(eq[s]) ? vale(M.get(eq[s])) : 0), 0); };
  return { teto, hoje, petHoje, pet, deles, junta, valor, fora, vale, itens };
}

(async () => {
  if (!time.length) throw new Error('sem time');
  const c0 = novo(), hoje = await medir(c0, true); hoje.F = c0.F;
  const forte = Object.entries(hoje.dano).sort((a, b) => b[1] - a[1])[0]?.[0], dps = time.filter(id => FN[H.get(id).a] === 'dps').sort((a, b) => total(H.get(b)) - total(H.get(a)))[0] || time.find(id => NOME[H.get(id).a] === forte) || time[0];
  const nv = nivel(dps, total(H.get(dps))), doam = time.filter(id => id !== dps && !porque(H.get(id))), planos = [await caminho('nada', dps, 0, hoje)];
  if (doam.length && nv < PARA && X.f[ITEM]) for (const id of ['uma', 'ciclo']) { const p = await caminho(id, dps, PARA, hoje); if (p.trocas) planos.push(p); }
  // Peças de EXP: só se propõe o que a luta confirma, porque tirar peça de quem bate pode custar mais que o bônus.
  const B = await bonus(); let xp = null;
  if (B) { const prova = async (heroes) => { const c = novo(); for (const [id, v] of Object.entries(heroes)) c.veste.set(+id, { ...c.veste.get(+id), ...v }); c.F = hoje.F; c.centro = hoje.fase; return medir(c, true); };
    const apoios = time.filter(id => id !== dps), tentativas = []; const usaPet = id => (B.pet ? { pt: B.pet.key } : {});
    for (const id of apoios) { const eq = B.junta(id), v = Math.min(B.teto, B.valor(eq)); if (v < B.hoje + .005 && !B.pet) continue; const heroes = { [id]: { eq: v >= B.hoje + .005 ? eq : H.get(id).eq, ...usaPet(id) } };
      for (const s of SLOTS) { const nova = heroes[id].eq[s], velha = (H.get(id).eq || {})[s] || 0; if (!nova || nova === velha) continue; const o = time.find(q => q !== id && (H.get(q).eq || {})[s] === nova); if (o) heroes[o] = { ...(heroes[o] || {}), eq: { ...((heroes[o] || {}).eq || H.get(o).eq), [s]: velha } }; }
      tentativas.push({ id, soma: v, heroes }); }
    tentativas.sort((a, b) => b.soma - a.soma); const base = tentativas.length ? await prova({}) : null; let boa = null; for (const t of tentativas.slice(0, 4)) { const x = await prova(t.heroes); if (!boa || x.xp > boa.xp) boa = { ...t, xp: x.xp, chefe: x.chefe }; }
    const ajuda = B.fora.length ? apoios.map(id => { const eq = B.junta(id, B.fora), soma = Math.min(B.teto, B.valor(eq, B.fora)); return { id, soma, pecas: Object.values(eq).filter(i => B.fora.some(f => f.id === i)) }; }).filter(a => a.pecas.length).sort((a, b) => b.soma - a.soma || a.pecas.length - b.pecas.length)[0] : null, meu = Math.max(B.hoje, ...tentativas.map(t => t.soma));
    xp = { teto: B.teto, hoje: B.hoje, quem: B.deles[0].v > 0 ? B.deles[0].id : 0, pet: B.petHoje, troca: boa && base.xp && boa.xp > base.xp * 1.02 ? { para: boa.id, soma: boa.soma, pet: B.pet ? B.pet.v : B.petHoje, ganho: boa.xp / base.xp - 1, chefe: [base.chefe, boa.chefe], setup: { party: S.party, heroes: Object.fromEntries(Object.entries(boa.heroes).map(([id, v]) => [id, { ...v, eq: Object.fromEntries(Object.entries(v.eq || {}).filter(([, i]) => i)) }])) } } : null, ajuda: ajuda && ajuda.soma >= meu + .01 ? ajuda : null }; }
  const out = { hoje: { xp: Math.round(hoje.xp), fase: hoje.fase, chefe: hoje.chefe, fronteira: S.prog.max }, dps, nivel: nv, para: PARA, troca: TROCA, loja: { preco: loja.p, dia: loja.day }, planos, fora: time.filter(id => id !== dps && porque(H.get(id))).map(id => ({ id, por: porque(H.get(id)) })), xp, lutas, seg: Math.round((Date.now() - T0) / 1000) };
  if (opt('saida')) fs.writeFileSync(opt('saida'), JSON.stringify(out)); console.log(JSON.stringify(out)); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
