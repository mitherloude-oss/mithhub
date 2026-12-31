'use strict';
// "Um DPS carrega": quem recebe a EXP dos outros. O topo do servidor joga assim (27/12: 37 dos 40 primeiros têm um DPS só, uns 200
// níveis acima do resto). O porquê está no código do jogo: o inimigo bate em quem provoca ou em quem está na frente, e a vida cresce uns 2,5% por
// nível, então um tanque muito abaixo do DPS morre num golpe e o DPS vira o próprio tanque; o bônus do apoio quase não depende do
// nível dele (supF: 2,2 no 150 e 2,5 no 480); e a Transferência deixa juntar num só a EXP que cada um do time ganha inteira.
// Aqui os heróis lutam no NÍVEL REAL. O triagem.js nivela todo mundo, e com todos iguais um DPS carregando nunca aparece.
// --plano: quem passa EXP para quem, e o save de depois das transferências e de um dia de farm (um por cenário) para o triagem.js --real montar o time.
// --doadores arquivo: heróis das contas de baixo que também podem passar EXP (valor-help.ts). Vêm por troca, e a cópia parada desta conta volta no lugar.
// Cenário "inteiro": o DPS de lá vem para carregar, sem gastar ninguém das outras contas.
// --medir arquivo: os times que ele montou contra o de hoje, com o nível e o refino de verdade: EXP por minuto e chefes. --sem-base: só os times.
const { Worker } = require('worker_threads'); const os = require('os'), fs = require('fs'), path = require('path');
const { abrir } = require('./sim');
const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const SAVE = path.resolve(args[0]), T0 = Date.now(), S = JSON.parse(fs.readFileSync(SAVE, 'utf8')), g = abrir(SAVE), mx = S.prog.max, SLOTS = ['arma', 'habilidade', 'mouse', 'mousepad', 'teclado', 'idolo'];
const NW = Math.max(1, Math.min(8, Math.floor(os.cpus().length / 2))), livres = [], fila = [], pend = new Map(); let seq = 0, lutas = 0;
for (let i = 0; i < NW; i++) { const w = new Worker(path.join(__dirname, 'trab.js'), { workerData: { save: SAVE } }); livres.push(w);
  w.on('message', m => { const p = pend.get(m.id); pend.delete(m.id); livres.push(w); m.err ? p.no(new Error(m.err)) : p.ok(m.out); andar(); }); w.on('error', e => { console.error(e); process.exit(1); }); }
function andar() { while (livres.length && fila.length) livres.pop().postMessage(fila.shift()); }
function lutar(setup, stage, de, ate) { const ps = []; lutas += Math.max(0, ate - de);
  for (let i = de; i < ate; i += 4) { const seeds = []; for (let k = i; k < Math.min(ate, i + 4); k++) seeds.push(4401 + stage + k * 7919); ps.push(new Promise((ok, no) => { const id = ++seq; pend.set(id, { ok, no }); fila.push({ id, setup, stage, seeds }); })); }
  andar(); return Promise.all(ps).then(v => v.flat()); }

const H = new Map(S.heroes.map(h => [h.id, h])), med = v => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0), vit = v => med(v.map(r => r.win)), soma = (v, f) => v.reduce((a, x) => a + f(x), 0);
const FN = JSON.parse(g.ev('JSON.stringify(AGENTS.map(a=>a.role))')), NOME = JSON.parse(g.ev('JSON.stringify(AGENTS.map(a=>a.name))'));
const total = h => { g.ctx.__h = { r: h.r, lv: h.lv || 1, xp: h.xp || 0, txp: h.txp || 0 }; return g.ev('heroTotXp(__h)'); };
/** O herói com mais EXP, pela conta do jogo (o nível sobe com o custo da raridade dele). */
const comXp = (h, x) => { const o = { r: h.r, lv: h.lv || 1, xp: h.xp || 0, txp: total(h) }; g.ctx.__h = o; g.ctx.__x = x / 8; g.ev('for(let k=0;k<8;k++)addHeroXp(__h,__x)'); return { lv: o.lv, xp: o.xp, txp: o.txp }; };
const time = S.party.filter(id => H.has(id));
// O VIP paga mais EXP fora da luta (campRwMul). Com ele, a conta bate com o jogo: 29/12, 5 h nas quatro contas, 0,99 a 1,01 do real. O boost dura horas e fica de fora.
const VIP = +S.vipEnd > Date.now() ? +g.ev("typeof VIP==='object'&&VIP.XP||1") || 1 : 1;

/** EXP por minuto e chefes de um time. A EXP cai quando a fase fica muito atrás da fronteira (xpFrontMul), então passar chefe pode render menos: as duas contas saem. */
async function medir(setup) {
  const nove = x => Math.floor(x / 10) * 10 + 9, b0 = nove(mx), R = new Map(), roda = async (fs_, n) => { await Promise.all(fs_.map(async f => { const r = R.get(f) || []; r.push(...await lutar(setup, f, r.length, n)); R.set(f, r); })); };
  // Sobe até um chefe que ele quase nunca vence. Quem vence menos de metade das vezes para ali.
  const chefes = []; for (let b = b0, fim = false; !fim && b < b0 + 200; b += 40) { const v = [0, 10, 20, 30].map(k => b + k); await roda(v, 24); for (const f of v) { if (fim) continue; chefes.push({ fase: f, vit: vit(R.get(f)) }); fim = vit(R.get(f)) < .5; } }
  const vence = chefes.filter(c => c.vit >= .5).length, nova = vence ? b0 + 10 * vence : mx;
  const fases = []; for (let f = Math.max(9, b0 - 160); f < nova; f += 10) fases.push(f); if (!fases.length) fases.push(Math.max(0, mx - 1)); await roda(fases, 6);
  const ritmo = (f, F) => { const r = R.get(f); return vit(r) < .6 ? 0 : soma(r, x => (x.win ? x.x : 0)) / soma(r, x => x.d) * 60 * VIP * g.ev(`typeof xpFrontMul==='function'?xpFrontMul(${f},${F}):1`); };
  const melhor = F => fases.filter(f => f <= F).map(f => ({ fase: f, xp: ritmo(f, F) })).sort((a, b) => b.xp - a.xp), dois = [mx, nova];
  await roda([...new Set(dois.flatMap(F => melhor(F).slice(0, 4).map(x => x.fase)))], 24);
  const [a, b] = dois.map(F => { const x = melhor(F)[0]; return { fase: x.fase, xp: Math.round(x.xp), vit: vit(R.get(x.fase)) }; });
  const dano = new Map(); for (const r of R.get(a.fase)) for (const h of r.her || []) dano.set(h.n, (dano.get(h.n) || 0) + h.dmg + (h.dot || 0)); const D = [...dano.values()].reduce((x, y) => x + y, 0) || 1;
  return { parada: a, nova: { ...b, fronteira: nova }, chefes, dano: Object.fromEntries([...dano].map(([n, d]) => [n, d / D])) };
}

// O time é procurado com os níveis de daqui a uma semana: um herói novo ou que deu lugar à cópia precisa desses dias para mostrar o que vale.
// AJUDA_DIAS: a loja vende duas de 30% por dia, e quem vem de outra conta pode esperar a de amanhã; menos de 30% não paga um herói treinado.
const DIA = 1440, APOIO_MIN = .3, DIAS = 7, AJUDA_DIAS = 2, POR_CONTA = 4;
async function plano() {
  const hoje = await medir({}), xpDia = hoje.parada.xp * DIA;
  const X = JSON.parse(g.ev("JSON.stringify({f:typeof XFER==='undefined'?{}:XFER,o:typeof XFER_GOLD==='undefined'?{}:XFER_GOLD})")), bolsa = S.cons || {};
  // O que há na bolsa e o que o ouro ainda compra na loja hoje (os maiores primeiro).
  const dia = new Date(Date.now() - 3 * 36e5).toISOString().slice(0, 10), comprado = k => (S.xpBuy && S.xpBuy.d === dia ? +S.xpBuy[k] || 0 : 0);
  const estoque = dias => { const itens = []; let ouro = +S.gold || 0;
    for (const k of Object.keys(X.f).sort((a, b) => X.f[b] - X.f[a])) {
      for (let i = 0; i < Math.min(20, Math.floor(+bolsa[k] || 0)); i++) itens.push({ k, f: X.f[k], ouro: 0, dia: 0 });
      for (let d = 0; X.o[k] && d < (X.f[k] >= APOIO_MIN ? dias : 1); d++) for (let i = d ? 0 : comprado(k); i < X.o[k].day && ouro >= X.o[k].p; i++) { ouro -= X.o[k].p; itens.push({ k, f: X.f[k], ouro: X.o[k].p, dia: d }); }
    }
    return itens; };
  const AJUDA = opt('doadores') ? JSON.parse(fs.readFileSync(opt('doadores'), 'utf8')) : null;
  // O jogo recusa quem está em qualquer equipe: o plano diz de quais tirar. Masmorra em andamento não dá para mexer.
  const eq = (k, t) => [k, new Set((Array.isArray(t) ? t : []).map(Number))], outras = [eq('gbt', S.gbt), eq('twt', S.twt), eq('atk', S.pvp && S.pvp.atk), eq('def', S.pvp && S.pvp.def)];
  const masmorra = new Set(Array.isArray(S.presets) && Number.isSafeInteger(S.dunPs) && S.presets[S.dunPs] ? (S.presets[S.dunPs].ids || []).map(Number) : []);
  const fora = h => !!h.ex, no = new Set(time);
  // Quem pode carregar: DPS Lendário ou melhor, ou o Épico que já está no time. O Koda às vezes bate mais que todos: na primeira semana ele empata com o
  // DPS, em um mês perde (28/12, contas 2 e 3), e os dois rendem mais juntos. Por isso ele só carrega na conta sem DPS nenhum. A cópia que perde em tudo fica de fora.
  const batedor = time.find(id => NOME[H.get(id).a] === Object.entries(hoje.dano).sort((a, b) => b[1] - a[1])[0]?.[0]);
  // Do mesmo personagem fica a mais rara, menos quando a outra tem bem mais EXP: aí as duas disputam.
  const pior = (x, y) => x.a === y.a && y.r >= x.r && total(y) * 1.5 >= total(x) && (y.r > x.r || (med(y.b) >= med(x.b) && (med(y.b) > med(x.b) || total(y) > total(x) || y.id < x.id)));
  const dps = S.heroes.filter(h => !fora(h) && FN[h.a] === 'dps' && (h.r >= 4 || (no.has(h.id) && h.r >= 3)));
  let carrega = dps.length ? dps : S.heroes.filter(h => !fora(h) && (h.id === batedor || (FN[h.a] === 'dps' && h.r >= 3))); carrega = carrega.filter(x => x.id === batedor || !carrega.some(y => y !== x && pior(x, y)));
  const forca = h => (h.id === batedor ? 1e4 : no.has(h.id) ? 5e3 : 0) + h.r * 100 + med(h.b) + 100 * Math.log10(1 + total(h) / 1e6); carrega = carrega.sort((a, b) => forca(b) - forca(a)).slice(0, 8);
  // O time leva um só dos candidatos. Sem apoio que chegue para as outras vagas, só o melhor deles carrega, e os outros DPS seguem como estão.
  const cand = new Set(carrega.map(c => c.id)), apoio = new Set(S.heroes.filter(h => !cand.has(h.id) && !fora(h) && h.r >= 2).map(h => h.a)); if (apoio.size < time.length - 1) carrega = carrega.slice(0, 1);
  // Doar gasta o herói para sempre: só sai quem tem outro igual, de raridade igual ou maior, que fica na conta. De Raro para baixo não precisa.
  // `fixo`: a pessoa marcou para ficar (ou tem Selo de Valor e ela não liberou).
  const podeDoar = h => !h.fixo && !h.lk && !h.br && h.r < 7 && !fora(h) && !masmorra.has(h.id);
  const reposicao = (h, saem) => S.heroes.filter(y => y.a === h.a && y.id !== h.id && y.r >= h.r && !fora(y) && !saem.has(y.id)).sort((x, y) => y.r - x.r || total(y) - total(x) || med(y.b) - med(x.b))[0];
  // Quem vem de outra conta também precisa de um igual: um que fica lá, ou uma cópia parada daqui, quase sem EXP e repetida, que volta na mesma troca.
  const livreAqui = (y, presos) => !no.has(y.id) && !cand.has(y.id) && !presos.has(y.id) && !fora(y) && !masmorra.has(y.id) && !outras.some(([, t]) => t.has(y.id)) && !y.fixo && !y.lk && !y.vs && !!(y.c && y.c.o) && S.heroes.some(z => z !== y && z.a === y.a && z.r >= y.r && !presos.has(z.id));
  const deFora = (h, saem, presos) => (AJUDA.some(y => y.conta === h.conta && y.a === h.a && y.id !== h.id && y.r >= h.r && !saem.has(y.id)) ? { volta: 0 }
    : (y => y && { volta: y.id })(S.heroes.filter(y => y.a === h.a && y.r >= h.r && total(y) <= total(h) * .1 && livreAqui(y, presos)).sort((x, y) => x.r - y.r || total(x) - total(y))[0]));
  // Com um DPS vindo inteiro (`c.conta`), o do mesmo personagem que está no time daqui sai de qualquer jeito: ele doa como se estivesse parado. Um mais raro que ele nunca: gasto, não volta.
  const sobra = (h, c) => !!c.conta && h.a === c.a && c.r >= h.r;
  const passar = (c, doTime, ajuda, menos = []) => { const resta = estoque(ajuda ? AJUDA_DIAS : 1), saem = new Set(menos), ficam = new Set(), conta = {}, out = [], minimo = Math.max(xpDia * .25, total(c) * .03);
    for (const h of S.heroes.filter(h => h.id !== c.id && podeDoar(h) && (doTime || !no.has(h.id) || sobra(h, c))).concat(ajuda ? AJUDA.filter(h => h.sai) : []).sort((a, b) => total(b) - total(a))) {
      const k = resta.findIndex(i => (h.conta ? i.f >= APOIO_MIN : !i.dia)); if (k < 0 || saem.has(h.id)) continue; const it = resta[k], xp = Math.floor(total(h) * it.f); if (xp < minimo) continue;
      if (h.conta) { const lugar = (conta[h.conta] || 0) < POR_CONTA && deFora(h, saem, new Set([...ficam, ...saem])); if (!lugar) continue;
        resta.splice(k, 1); saem.add(h.id); if (lugar.volta) saem.add(lugar.volta); conta[h.conta] = (conta[h.conta] || 0) + 1;
        out.push({ de: h.id, para: c.id, item: it.k, pct: Math.round(it.f * 100), ouro: it.ouro, xp, noTime: false, doTimeDela: h.noTime, tirar: h.tirar, fica: 0, conta: h.conta, dia: it.dia, volta: lugar.volta }); continue; }
      const livre = sobra(h, c), rep = livre ? c : reposicao(h, saem);
      // Quem está no time só sai por 30% ou mais: por menos, um dia de farm rende o mesmo e ele fica.
      if ((!rep && h.r >= 3) || (no.has(h.id) && !livre && it.f < APOIO_MIN)) continue;
      resta.splice(k, 1); saem.add(h.id); if (rep) ficam.add(rep.id); out.push({ de: h.id, para: c.id, item: it.k, pct: Math.round(it.f * 100), ouro: it.ouro, xp, noTime: no.has(h.id) && !livre, tirar: outras.filter(([, t]) => t.has(h.id)).map(([k]) => k), fica: rep ? rep.id : 0 }); }
    return out; };
  const cenarios = [];
  // Um DPS de outra conta pode vir inteiro para carregar: na troca ele traz a EXP toda, e na Transferência só parte dela, e some. Volta o do mesmo personagem
  // com mais EXP daqui, mesmo mais raro: gasto aqui ele dá só parte da EXP, e lá segue carregando (29/12, EXP somada em 30 dias: a conta de lá perde 7%, contra 14% com uma cópia nível 1).
  // Um com Selo de Valor não sai: aí volta uma cópia fraca, e a conta de lá perde bem mais. O antes e depois dela é medido.
  const devolve = h => S.heroes.filter(y => y.a === h.a && y.r >= 3 && podeDoar(y) && !y.vs && !!(y.c && y.c.o)).sort((x, y) => total(y) - total(x))[0];
  const melhorAqui = Math.max(0, ...carrega.map(total)), inteiro = (AJUDA || []).filter(h => h.sai && FN[h.a] === 'dps' && h.r >= 4 && total(h) > melhorAqui && !S.heroes.some(y => y.a === h.a && total(y) >= total(h))).sort((a, b) => total(b) - total(a))
    .map(h => { const y = devolve(h), v = y ? { volta: y.id } : deFora(h, new Set(), new Set()); return v && { h, volta: v.volta }; }).find(Boolean);
  if (inteiro) H.set(inteiro.h.id, inteiro.h);
  const donos = carrega;
  for (const id of ['parados', 'apoio', 'inteiro']) {
    // Cada cenário é uma busca de minutos: com um DPS inteiro para vir, ele toma o lugar do cenário que gasta o time.
    if (id === (inteiro ? 'apoio' : 'inteiro')) continue; const doTime = id === 'apoio', vem = id === 'inteiro' ? inteiro : null, carrega = vem ? [vem.h] : donos;
    const P = Object.fromEntries(carrega.map(c => [c.id, vem ? passar(c, false, false, [vem.volta]) : passar(c, doTime, !!AJUDA)])); if (doTime && !Object.values(P).some(v => v.some(t => t.noTime))) continue;
    // Um save só para todos os candidatos: cada um já com a EXP que receberia (o time leva só um deles). Quem doa sai, menos se também for candidato.
    const z = JSON.parse(JSON.stringify(S)), saem = new Set([...Object.values(P).flat().flatMap(t => [t.de, t.volta || 0]), vem ? vem.volta : 0].filter(id => id && !P[id])), niveis = {}; if (vem) z.heroes.push(JSON.parse(JSON.stringify(vem.h)));
    for (const h of z.heroes) { const c = P[h.id], v = comXp(H.get(h.id), (c ? soma(c, t => t.xp) : 0)); if (c) niveis[h.id] = v.lv; Object.assign(h, comXp({ ...h, ...v }, DIAS * xpDia)); }
    const main = carrega.find(c => c.id === batedor) || carrega[0], doa = new Set((P[main ? main.id : 0] || []).map(t => t.de));
    // O time de onde a busca parte: o de hoje, com a cópia no lugar de quem doou e um candidato só.
    const usados = new Set(); z.party = S.party.map(id => { let x = id; if (doa.has(id) || (saem.has(id) && !P[id])) x = (P[main.id].find(t => t.de === id) || Object.values(P).flat().find(t => t.de === id) || {}).fica || 0; else if ((P[id] || (vem && cand.has(id))) && main && id !== main.id) x = 0;
      const h = H.get(x), velho = z.heroes.find(y => y.id === id), novo = z.heroes.find(y => y.id === x); if (!h || [...usados].some(u => H.get(u).a === h.a)) return 0; usados.add(x);
      if (x !== id) { novo.ab = velho.ab.slice(); novo.pt = velho.pt || ''; for (const s of SLOTS) { const i = velho.eq[s]; if (i) { novo.eq = { ...novo.eq, [s]: i }; delete velho.eq[s]; z.items.find(y => y.id === i).eq = x; } } velho.pt = ''; } return x; });
    // Time sem DPS: quem carrega entra na vaga do tanque (ou de quem menos bate), com as peças dele.
    if (main && !z.party.includes(main.id)) {
      const A = id => (id ? H.get(id).a : -1), igual = z.party.find(id => A(id) === main.a), custo = id => (!id ? -2 : FN[A(id)] === 'tank' ? -1 : hoje.dano[NOME[A(id)]] || 0);
      const k = z.party.map((id, i) => ({ id, i })).filter(x => !igual || x.id === igual).sort((x, y) => custo(x.id) - custo(y.id))[0];
      const velho = z.heroes.find(y => y.id === (k.id || S.party[k.i])), novo = z.heroes.find(y => y.id === main.id); z.party[k.i] = main.id;
      if (velho) { for (const s of SLOTS) { const i = velho.eq[s]; if (i) { novo.eq = { ...novo.eq, [s]: i }; delete velho.eq[s]; z.items.find(y => y.id === i).eq = main.id; } } novo.pt = velho.pt || novo.pt || ''; velho.pt = ''; }
    }
    // Vaga que sobrou (o outro DPS saiu, ou o doador não tem cópia): entra o melhor parado que ainda não está, para a busca começar com cinco.
    const vaga = z.party.map((id, k) => (id ? -1 : k)).filter(k => k >= 0 && S.party[k]), banco = z.heroes.filter(h => !fora(h) && !saem.has(h.id) && !doa.has(h.id) && !(P[h.id] && z.party.includes(main.id)) && !z.party.includes(h.id)).sort((a, b) => b.r - a.r || b.lv - a.lv || med(b.b) - med(a.b));
    for (const k of vaga) { const h = banco.find(h => !z.party.some(p => p && H.get(p).a === h.a) && !(P[h.id] && z.party.some(p => P[p]))); if (!h) continue; z.party[k] = h.id; const velho = z.heroes.find(y => y.id === S.party[k]); if (!velho) continue;
      for (const s of SLOTS) { const i = velho.eq[s]; if (i) { h.eq = { ...h.eq, [s]: i }; delete velho.eq[s]; z.items.find(y => y.id === i).eq = h.id; } } h.pt = h.pt || velho.pt || ''; velho.pt = ''; }
    z.heroes = z.heroes.filter(h => !saem.has(h.id)); for (const i of z.items) if (saem.has(i.eq)) i.eq = 0;
    cenarios.push({ id, carrega: carrega.map(c => c.id), passar: P, niveis, save: JSON.stringify(z), ...(vem ? { vem: { de: vem.h.id, conta: vem.h.conta, volta: vem.volta, tirar: vem.h.tirar, tirarVolta: outras.filter(([, t]) => t.has(vem.volta)).map(([k]) => k) } } : AJUDA ? { so: Object.fromEntries(carrega.map(c => [c.id, passar(c, doTime, false)])) } : {}) });
  }
  return { hoje, xpDia, batedor: batedor || 0, ouro: +S.gold || 0, cenarios };
}

async function comparar() {
  const { xpDia, times } = JSON.parse(fs.readFileSync(opt('medir'), 'utf8')), nivel = (id, xp) => comXp(H.get(id), xp).lv, base = !args.includes('--sem-base'), hoje = base ? await medir({}) : null, out = [];
  const daqui = (setup, xp) => ({ ...setup, heroes: { ...setup.heroes, ...Object.fromEntries((setup.party || time).filter(Boolean).map(id => [id, { ...(setup.heroes || {})[id], lv: nivel(id, xp(id)) }])) } });
  // O time de hoje cresce no mesmo passo dos planos (um dia, e mais seis no ritmo novo): sem isso, não mudar nada aparecia como 8% de ganho.
  // Só a EXP que o time de hoje junta em 7 dias, para o Analisar projetar os níveis. Em três passos: no ritmo de hoje, parado, dava a metade.
  if (args.includes('--so-hoje')) { let junta = 0, ritmo = hoje.parada.xp; for (const dias of [1, 2, 4]) { junta += dias * ritmo * DIA; if (dias < 4) { const x = junta; ritmo = (await medir(daqui({}, () => x))).parada.xp; } } return { hoje, sete: junta, times: [] }; }
  const passo = base && xpDia ? xpDia : base ? hoje.parada.xp * DIA : 0, logo = base ? await medir(daqui({}, () => passo)) : null, semana = base ? await medir(daqui({}, () => passo + 6 * logo.parada.xp * DIA)) : null;
  // passar com "dia" 1 só chega amanhã. sem: o mesmo time só com a EXP da própria conta, para dizer o que a ajuda das outras rendeu.
  for (const { party, heroes, passar, sem } of times) {
    const dado = (id, lista = passar, dia = 9) => soma(lista.filter(t => t.para === id && (t.dia || 0) <= dia), t => t.xp), st = { party, heroes: { ...Object.fromEntries(time.filter(p => !party.includes(p)).map(p => [p, { eq: Object.fromEntries(SLOTS.map(s => [s, 0])) }])), ...heroes } };
    const agora = await medir(daqui(st, id => dado(id, passar, 0))), um = xpDia === null ? agora.parada.xp * DIA : xpDia, emSete = async lista => { const amanha = await medir(daqui(st, id => dado(id, lista) + um)); return { amanha, sete: await medir(daqui(st, id => dado(id, lista) + um + 6 * amanha.parada.xp * DIA)) }; };
    const { amanha, sete } = await emSete(passar), sozinha = sem ? (await emSete(sem)).sete : null;
    const niveis = x => Object.fromEntries(party.filter(Boolean).map(id => [id, nivel(id, x(id))]));
    out.push({ agora, amanha, semana: sete, ...(sozinha ? { sozinha } : {}), niveis: niveis(id => dado(id)), niveisSemana: niveis(id => dado(id) + um + 6 * amanha.parada.xp * DIA) });
  }
  return { ...(base ? { hoje, semana, niveisSemana: Object.fromEntries(time.map(id => [id, nivel(id, 7 * hoje.parada.xp * DIA)])) } : {}), times: out };
}

(async () => {
  if (!time.length) throw new Error('sem time');
  const out = await (opt('medir') ? comparar() : plano()); out.lutas = lutas; out.seg = Math.round((Date.now() - T0) / 1000);
  if (opt('saida')) fs.writeFileSync(opt('saida'), JSON.stringify(out));
  console.log(JSON.stringify({ ...out, cenarios: (out.cenarios || []).map(c => ({ ...c, save: c.save.length })) })); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
