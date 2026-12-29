'use strict';
// Triagem rápida de MUITOS itens e heróis novos: poucas lutas em todos, muitas só em quem sobra, e confirmação com lutas novas.
// Opções: [--itens novos|todos|id,id] [--herois novos|todos|nada|id,id] [--mercado arquivo] [--saida arquivo]
// Sem opções: todos os heróis fora do time (a etiqueta de novo some e um mais forte ficava esquecido), os itens novos e
// --so herois|itens: só heróis e habilidades, ou só peças. --times arquivo: não procura; compara os times do arquivo com o de hoje e fica com
// o melhor (com --sempre, fica com o primeiro e só faz o relatório).
// as peças livres, dos dois só de Épico para cima (raridade menor, só se faltar Épico). --cheio dá todas as lutas a todos e --esforco N multiplica as montagens sorteadas (só para validar a triagem).
const { Worker } = require('worker_threads');
const os = require('os'), fs = require('fs'), path = require('path');
const { abrir } = require('./sim');
const { SLOTS, atributos, criar } = require('./distribuir');
const { criarEquipe, forcaDe, forcaDaLuta, quantosTimes } = require('./equipe');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const ORIG = path.resolve(args[0] && !args[0].startsWith('--') ? args[0] : path.join(__dirname, '../../dados/saves/save-atual.json'));
const CHEIO = args.includes('--cheio'), ESFORCO = +opt('esforco', 1), RF = +opt('rf', 3), T0 = Date.now();
const SLOTN = { arma: 'Arma', habilidade: 'Capacete', mouse: 'Peitoral', mousepad: 'Calça', teclado: 'Bota', idolo: 'Acessório' };
const RAR = ['Comum', 'Incomum', 'Raro', 'Épico', 'Lendário', 'Mítico', 'Supremo'];
// Cortes tirados do histórico (59 análises, 166 trocas aceitas até 17/12). --sem-cortes desliga todos, para auditar.
//  Herói luta em TODAS as vagas. Até 19/12 entrava só na da própria função, e um time sem tanque nunca testava um: o Brax
//     no lugar do Elyon levou o chefe 259 de 45% para 95%.
const CORTES = !args.includes('--sem-cortes');
// --um-por-vez: a busca antiga (um herói por vez e depois as peças), para comparar com a do time inteiro.
const UM_POR_VEZ = args.includes('--um-por-vez');
// --rapido: só o time escolhido e os placares. Sem peças paradas, duelos nem explicações: para medir quanto uma conta perde na ALT.
const RAPIDO = args.includes('--rapido');
// --trocas arquivo: parte do save é de outras contas (o número da peça diz de qual) e trazê-la custa diamante. { bloco, vagas: { conta: lugares já pagos } }
const TROCAS = opt('trocas') ? JSON.parse(fs.readFileSync(opt('trocas'), 'utf8')) : null;
const SO = opt('so', ''), TIMES = opt('times') ? JSON.parse(fs.readFileSync(opt('times'), 'utf8')) : null;
// Orçamento em LUTAS, não em relógio: passado dele, a busca para de procurar mais e fica com o melhor que já confirmou.
// Com relógio, a resposta mudava com o PC ocupado (a mesma régua deu a Couraça #7522 em 503 s e a #7381 em 831 s).
// Conta as lutas pedidas, mesmo as que vêm do cache: assim o cache não muda a resposta.
// O relógio fica só como trava, bem abaixo dos 25 min em que o hub desiste: PC lento (ou de 4 núcleos) ainda termina com resposta.
const ORC = +opt('lutas', 30000), LIMITE = +opt('minutos', 14) * 60000, haTempo = () => lutas < ORC && Date.now() - T0 < LIMITE;
// Passado do relógio (PC lento), o que só explica o resultado fica de fora: melhor uma lista menor que perder a análise inteira.
const comFolga = () => Date.now() - T0 < LIMITE + 180000;
const seg = () => `${((Date.now() - T0) / 1000).toFixed(0)}s, ${lutas} lutas${reais !== lutas ? ` (${reais} de verdade)` : ''}`;

// Todos no mesmo nível (visão de longo prazo), num save temporário.
const S = JSON.parse(fs.readFileSync(ORIG, 'utf8'));
// --mercado arquivo.json: só os anúncios lidos da tela do Mercado entram no teste, com o preço no nome.
const MERCADO = opt('mercado'); let FALHAS = [];
if (MERCADO) { const { converter } = require('./mercado-tela'), c = converter(abrir(ORIG), JSON.parse(fs.readFileSync(MERCADO, 'utf8')));
  for (const x of [...S.items, ...S.heroes]) x.nw = false; S.items.push(...c.itens); S.heroes.push(...c.herois); FALHAS = c.falhas;
  console.log(`Mercado: ${c.itens.length} itens e ${c.herois.length} heróis lidos, ${c.falhas.length} sem leitura ${c.falhas.slice(0, 3).join(' | ')}`); }
// --real: cada herói luta com o nível do save (carregador.js já pôs nele a EXP que cada um vai ter). --carrega id,id: destes, só um por time.
const REAL = args.includes('--real'), CARREGA = new Set(opt('carrega', '').split(',').filter(Boolean).map(Number));
const NIV = +opt('nivel', Math.max(...S.heroes.filter(h => S.party.includes(h.id)).map(h => h.lv)));
const NIVEL_REAL = new Map(REAL ? [] : S.heroes.filter(h => h.lv > 0).map(h => [h.id, h.lv]));
// Com --real o save já vem com os níveis de daqui a 7 dias: os de hoje chegam à parte, só para os duelos.
const HOJE_NIV = opt('niveis') ? new Map(JSON.parse(fs.readFileSync(opt('niveis'), 'utf8'))) : NIVEL_REAL;
if (!REAL) for (const h of S.heroes) { h.lv = NIV; h.xp = 0; }
const SAVE = path.join(os.tmpdir(), `triagem-${process.pid}.json`);
fs.writeFileSync(SAVE, JSON.stringify(S));
process.on('exit', () => fs.rmSync(SAVE, { force: true }));
const H = new Map(S.heroes.map(h => [h.id, h])), I = new Map(S.items.map(i => [i.id, i]));
const g = abrir(SAVE), EXIBE = g.ev('Object.fromEntries(Object.values(ITEM_NAMES).flat().map(n=>[n,inm(n)]))'), tag = x => (x.mk ? `(${x.mk})` : '#' + x.id);
const AG = g.ev('AGENTS.map(a=>({n:a.name,fn:a.role==="healer"||a.role==="buffer"?"apoio":a.role,ab:a.abil.map(x=>x.n||x.name)}))');
const nomeH = id => `${AG[H.get(id).a].n} ${RAR[H.get(id).r]} ${tag(H.get(id))}`;
const nomeI = id => (I.get(id) ? `${EXIBE[I.get(id).nm] || I.get(id).nm} ${RAR[I.get(id).r]} ${tag(I.get(id))}` : '(vazio)');

// No máximo metade do processador: os jogos abertos vêm primeiro. --workers N fixa (a resposta não muda: o orçamento é em lutas).
const NW = +opt('workers', 0) || Math.max(1, Math.min(8, Math.floor(os.cpus().length / 2)));
const livres = [], fila = [], pend = new Map(); let seq = 0, lutas = 0, reais = 0;
for (let i = 0; i < NW; i++) {
  const w = new Worker(path.join(__dirname, 'trab.js'), { workerData: { save: SAVE } });
  w.on('message', m => { const p = pend.get(m.id); pend.delete(m.id); livres.push(w); m.err ? p.no(new Error(m.err)) : p.ok(m.out); bombear(); });
  w.on('error', e => { console.error('trabalhador caiu', e); process.exit(1); });
  livres.push(w);
}
function bombear() { while (livres.length && fila.length) livres.pop().postMessage(fila.shift()); }
// A luta é determinística: a mesma montagem, na mesma fase, com a mesma semente, dá sempre o mesmo resultado.
// Cada uma luta uma vez só; as repetidas (parede, confirmações, quem vira o time atual) vêm daqui.
// A chave é o texto da montagem na hora do pedido (o código pode mexer no objeto depois); cada pedido leva uma cópia.
const CACHE = new Map(), copia = o => JSON.parse(JSON.stringify(o)), SEM_CACHE = args.includes('--sem-cache'); // --sem-cache: só para conferir
// Resumo de 53 bits do texto da montagem (cyrb53): a chave fica curta para guardar em disco entre análises.
function resumo(t) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
// O que esta análise usou (para a memória em disco) e as primeiras lutas pedidas, inteiras, que servem de sonda.
// Pedidas, e não só as lutadas: com um time novo, as sondas da memória antiga não são usadas e a nova ficava sem nenhuma.
const USADAS = new Set(), SONDA = [];
function pedir(setup, stages, seeds) {
  const t = JSON.stringify(setup), k = resumo(t), chaves = seeds.map((sd, i) => `${k}|${stages[i]}|${sd}`);
  if (SEM_CACHE) CACHE.clear();
  const falta = chaves.map((c, i) => (CACHE.has(c) ? -1 : i)).filter(i => i >= 0);
  lutas += seeds.length;
  if (MEMORIA) chaves.forEach((c, i) => { USADAS.add(c); if (SONDA.length < 4) SONDA.push({ s: t, st: stages[i], sd: seeds[i], k: c }); });
  if (!falta.length) return Promise.all(chaves.map(c => CACHE.get(c).then(copia)));
  reais += falta.length;
  const vem = new Promise((ok, no) => { const id = ++seq; pend.set(id, { ok, no }); fila.push({ id, setup, stage: falta.map(i => stages[i]), seeds: falta.map(i => seeds[i]) }); });
  // Guardado como promessa: outro pedido igual que chegue antes da resposta espera a mesma luta.
  falta.forEach((i, j) => CACHE.set(chaves[i], vem.then(out => out[j])));
  return Promise.all(chaves.map(c => CACHE.get(c).then(copia)));
}
// Memória da última análise desta conta (--memoria arquivo): as lutas já feitas não lutam de novo.
// Só vale no mesmo nível; antes de usar, refaz as lutas-sonda e joga tudo fora se alguma der diferente
// (algo do save fora da montagem mudou: VIP, evento, melhoria da conta). Versão 2: o nome da luta diz o refino de toda peça.
const MEMORIA = opt('memoria', ''); let herdou = false;
async function lembrar() {
  if (!MEMORIA || SEM_CACHE) return;
  let m; try { m = JSON.parse(fs.readFileSync(MEMORIA, 'utf8')); } catch { return; }
  if (!m || m.v !== 2 || m.niv !== NIV || !Array.isArray(m.sonda) || !m.sonda.length || !m.lutas) return console.log('Memória: de outro nível ou vazia, não usada');
  // Herói ou peça da sonda que já saiu da conta dá erro na luta: é o mesmo que dar diferente.
  const refeitas = await Promise.all(m.sonda.map(x => new Promise((ok, no) => { const id = ++seq; pend.set(id, { ok, no }); fila.push({ id, setup: JSON.parse(x.s), stage: [x.st], seeds: [x.sd] }); bombear(); }).then(out => out[0]))).catch(() => null);
  if (!refeitas || refeitas.some((r, i) => JSON.stringify(enxuta(r, m.sonda[i].sd)) !== JSON.stringify(m.lutas[m.sonda[i].k]))) return console.log('Memória: a sonda deu diferente, não usada');
  for (const [c, r] of Object.entries(m.lutas)) CACHE.set(c, Promise.resolve(r));
  herdou = true;
  console.log(`Memória: ${Object.keys(m.lutas).length} lutas da última análise`);
}
const enxuta = (r, sd) => ({ win: r.win, d: r.d, x: r.x, bf: r.bf, ...(r.her && (sd - 100) % 7919 === 0 ? { her: r.her } : {}) });
async function memoriaTexto() {
  const lutas = {};
  // Só o que a análise lê de uma luta (vitória, duração, XP, vida do chefe); o placar por herói só nas lutas de
  // chefe da base 77 (semente 100 + k·7919), as do "quem carrega o time". Com tudo, eram 16 MB por conta.
  for (const c of USADAS) lutas[c] = enxuta(await CACHE.get(c), +c.split('|')[2]);
  // herdou: a memória que veio passou na sonda, e o hub pode juntar as duas.
  return JSON.stringify({ v: 2, niv: NIV, herdou, sonda: SONDA, lutas });
}
// Uma montagem, uma luta em cada fase pedida.
function umaDeCada(setup, stages, seed) {
  const p = pedir(setup, stages, stages.map((_, i) => seed + i));
  bombear();
  return p;
}
function lutar(setup, stage, de, ate, base) {
  const ps = [];
  for (let i = de; i < ate; i += 8) {
    const seeds = []; for (let k = i; k < Math.min(ate, i + 8); k++) seeds.push(base + k * 7919);
    ps.push(pedir(setup, seeds.map(() => stage), seeds));
  }
  bombear();
  return Promise.all(ps).then(x => x.flat());
}

const clone = o => JSON.parse(JSON.stringify(o));
// Todas as peças lutam com o mesmo refino mínimo, as de hoje também: senão a nova ganhava só por entrar refinada.
const REFINADAS = Object.fromEntries(S.items.filter(i => (i.rf || 0) < RF).map(i => [i.id, RF]));
// Vaga vazia (herói em expedição, conta nova) fica fora do time que luta; `vagas` guarda o lugar de cada herói no jogo.
const cheias = party => { const vagas = party.map((p, k) => (p ? k : -1)).filter(k => k >= 0); return { party: vagas.map(k => party[k]), vagas }; };
function inicial() {
  const st = { ...cheias(S.party), heroes: {}, saiu: [], rf: { ...REFINADAS } };
  for (const id of st.party) { const h = H.get(id); st.heroes[id] = { ab: h.ab.slice(), eq: Object.fromEntries(SLOTS.map(s => [s, h.eq[s] || 0])), pt: h.pt || '' }; }
  return st;
}
function setup(st) {
  // Só o refino do que está vestido: com o de todas as peças da conta, um item novo no inventário mudava o nome de todas as
  // lutas e a memória da última análise não servia para nada (22/12). O refino de peça parada não entra em luta nenhuma.
  // Vai o refino de TODA peça vestida, mesmo a que já passa do mínimo: sem ele, refinar não mudava o nome e a memória respondia com a peça de antes.
  const rf = {}; for (const p of st.party) for (const s of SLOTS) { const i = (st.heroes[p] || { eq: {} }).eq[s], n = i ? Math.max((I.get(i) || {}).rf || 0, st.rf[i] || 0) : 0; if (n) rf[i] = n; }
  const s = { party: st.party, heroes: {}, rf };
  for (const id of st.saiu) s.heroes[id] = { eq: Object.fromEntries(SLOTS.map(x => [x, 0])) };
  return Object.assign(s, { heroes: Object.assign(s.heroes, st.heroes) });
}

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
// XP de um contra o do outro. Se o de hoje não vence nem o farm, quem vence ganha o dobro, e dois que não vencem empatam.
const maisXp = (a, b) => (b > 0 ? a / b - 1 : a > 0 ? 1 : 0);
function ganho(c, ref, base) {
  const A = c.L[base], B = ref.L[base], n = A.p.length, m = A.q.length;
  const dp = A.p.map((r, k) => ponto(r) - ponto(B.p[k])), dq = A.q.map((r, k) => ponto(r) - ponto(B.q[k]));
  const farm = A.f.length ? maisXp(xpm(A.f), xpm(B.f.slice(0, A.f.length))) : 0, v = (x, u) => med(x.map(y => (y - u) ** 2)) / Math.max(1, x.length - 1);
  const p = med(dp), q = med(dq), ritmo = (L, k) => L.f[k].x / L.f[k].d, mB = med(A.f.map((_, k) => ritmo(B, k))) || 1, df = A.f.map((_, k) => (ritmo(A, k) - ritmo(B, k)) / mB);
  return { g: farm + p + 0.5 * q, ep: Math.sqrt(v(df, med(df)) + v(dp, p) + 0.25 * v(dq, q)), farm, p, q, n, m };
}
// O mesmo ganho com a régua mais comprida: todas as lutas do time atual, e não só as das mesmas sementes. Com poucas, a sorte dele
// empurrava todos os candidatos para o mesmo lado, e a busca parava achando que ninguém melhorava (conta 4, 26/12).
function ganhoLivre(c, ref, base) {
  const A = c.L[base], B = ref.L[base], v = l => { const u = med(l); return med(l.map(y => (y - u) ** 2)) / Math.max(1, l.length - 1); }, ritmo = L => L.f.map(r => r.x / r.d), fa = ritmo(A), fb = ritmo(B), mB = med(fb) || 1;
  const [pa, pb, qa, qb] = [A.p, B.p, A.q, B.q].map(l => l.map(ponto)), farm = maisXp(xpm(A.f), xpm(B.f)), p = med(pa) - med(pb), q = med(qa) - med(qb);
  return { g: farm + p + 0.5 * q, ep: Math.sqrt((v(fa) + v(fb)) / mB ** 2 + v(pa) + v(pb) + 0.25 * (v(qa) + v(qb))), farm, p, q, n: pa.length, m: qa.length };
}
const novo = (st, d, x = {}) => ({ st, d, L: {}, ...x });
const pct = x => (x >= 0 ? '+' : '') + (x * 100).toFixed(1) + '%';

const DE_HOJE = inicial().heroes;
/** Põe a peça no herói; quem a usava no time fica com a que sai. */
function comPeca(st, p, iid) {
  const z = clone(st), s = I.get(iid).s, sai = z.heroes[p].eq[s], dono = z.party.find(q => z.heroes[q].eq[s] === iid);
  z.heroes[p].eq[s] = iid; if (dono) z.heroes[dono].eq[s] = sai; return z;
}
// duplas: só estas (vaga > habilidades) em vez de todas; a melhor dupla é do personagem, não da cópia.
function opcoesHeroi(st, ids, duplas) {
  const out = [];
  for (const hid of ids) { const a = H.get(hid).a, n = AG[a].ab.length; if (st.party.includes(hid)) continue;
    const igual = st.party.find(p => H.get(p).a === a); // a equipe só aceita um de cada personagem
    for (const sai of igual ? [igual] : st.party) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { if (i === j || (CORTES && !duplas && i > j) || (duplas && !duplas.has(a + '>' + sai + '>' + i + j))) continue;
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
// Herói da própria conta em expedição não entra no time: o jogo esvazia a vaga. O de outra conta (mk) só vem depois de voltar.
const emExpedicao = h => !!h.ex && !h.mk;
// Herói pior em tudo que outro igual (raridade e os 6 atributos) nunca entra: sai sem gastar luta.
// Com folga, sai também a cópia de raridade menor com atributos até 20 pontos melhores na média: a raridade pesa mais.
function semDominados(ids, folga) {
  const fora = new Map(), melhor = (x, y) => x.a === y.a && (!REAL || (x.lv || 1) >= (y.lv || 1) - 5) && ((x.r >= y.r && x.b.every((v, k) => v >= y.b[k]) && (x.r > y.r || x.b.some((v, k) => v > y.b[k]) || x.id < y.id)) || (folga && !x.anuncio && x.r > y.r && med(x.b) >= med(y.b) - 20));
  for (const id of ids) { const y = H.get(id), m = S.heroes.find(x => x.id !== id && !emExpedicao(x) && melhor(x, y)); if (m) fora.set(id, m.id); }
  return { ids: ids.filter(i => !fora.has(i)), fora };
}

const EI = CHEIO ? [[8, 48, 16]] : [[1, 4, 2], [3, 16, 6], [8, 48, 16]], EH = [[0, 0, 2], ...EI], CONF = [14, 160, 64];
// A 1ª passada usa cada dupla numa ordem só; aqui os finalistas ganham a ordem invertida para comparar.
function invertidas(v) {
  return v.map(c => { const z = clone(c.st); z.heroes[c.hid].ab.reverse(); const [i, j] = z.heroes[c.hid].ab;
    return novo(z, c.d.replace(/, com .*/, `, com ${AG[H.get(c.hid).a].ab[i]} + ${AG[H.get(c.hid).a].ab[j]}`), { hid: c.hid, dupla: c.dupla.replace(/\d+$/, '' + i + j) }); });
}
const podePassar = c => c.r.g + 3 * c.r.ep >= 0.012;
// Com porHeroi, cada herói do time segue com as suas melhores opções: sem isso, as finalistas viram variações de um só.
async function etapas(ref, ops, rot, E = EI, porHeroi = null) {
  let v = ops;
  for (let e = 0; e < E.length; e++) {
    await Promise.all([ref, ...v].map(c => ate(c, E[e], 0)));
    for (const c of v) { c.r = ganho(c, ref, 0); c.etapa = e; }
    v.sort((a, b) => b.r.g - a.r.g);
    console.log(`  ${rot} etapa ${e + 1}: ${v.length} opções, melhor ${pct(v[0].r.g)} ± ${pct(v[0].r.ep)} (${seg()})`);
    // Nem a melhor tem chance (mesma regra de 3 margens da confirmação): a etapa mais cara não precisa lutar.
    // Só com 3+ lutas de farm e 16+ de chefe: com 2 a 8 lutas a margem ainda não diz nada (nos heróis, a etapa [1,4,2]).
    if (CORTES && E[e][0] >= 3 && E[e][1] >= 16 && e < E.length - 1 && !v.some(podePassar)) { console.log(`  ${rot}: nenhuma opção pode passar, para aqui`); break; }
    // O mesmo corte, uma a uma: quem já não alcança o mínimo nem com 3 margens a favor não gasta a etapa cara (22/12).
    if (CORTES && E[e][0] >= 3 && E[e][1] >= 16 && e < E.length - 1) { const n = v.length; v = v.filter(podePassar); if (v.length < n) console.log(`  ${rot}: ${n - v.length} sem chance saem antes da próxima etapa`); }
    if (porHeroi && porHeroi[e] && e < E.length - 1) { const n = new Map(); v = v.filter(c => { const k = c.hid ?? c.mexe[0], x = (n.get(k) || 0) + 1; n.set(k, x); return x <= porHeroi[e]; }); }
    else if (e < E.length - 1) v = v.slice(0, e < E.length - 2 ? Math.max(20, Math.ceil(v.length * 0.25)) : 8);
    if (CORTES && e === E.length - 3 && v[0].hid && !v[0].fix) { const x = invertidas(v); v = v.concat(x); }
  }
  return v;
}
async function confirmar(ref, c, N = CONF) {
  // Sementes novas a cada confirmação, nunca usadas na escolha. Presas ao time de referência (uma amostra só dele para
  // todos os candidatos) parecia economia, mas uma amostra de sorte derrubava todos juntos: a régua perdeu a Couraça #7522 (21/12).
  const b = 100000 + 1000003 * (++confirmar.n);
  // Metade das lutas primeiro: se já está claro (passa ou falha com 3 margens de erro de folga), para aí. Na dúvida, luta tudo.
  const meio = N.map(x => Math.ceil(x / 2));
  await Promise.all([ate(ref, meio, b), ate(c, meio, b)]);
  const r1 = ganho(c, ref, b);
  if (CORTES && (r1.g + 3 * r1.ep < 0.012 || r1.g - 3 * r1.ep > Math.max(0.012, 2 * r1.ep))) { r1.ok = r1.g > Math.max(0.012, 2 * r1.ep); r1.cedo = true; r1.b = b; return r1; }
  await Promise.all([ate(ref, N, b), ate(c, N, b)]);
  const r = ganho(c, ref, b); r.ok = r.g > Math.max(0.012, 2 * r.ep); r.b = b; return r;
}
confirmar.n = 0;
// Saldo da conta (o dono, 19/12): compra que passa do que sobra de diamante ou ouro não entra; até 3 ficam como "passam do saldo".
// Vale o time inteiro: a montagem de peças traz várias compras de uma vez. dia null: o hub não conseguiu ler os diamantes, e a tela pede para conferir.
const SALDO = { dia: S.dia === null ? Infinity : +S.dia || 0, gold: +S.gold || 0 }, caros = [], jaCaros = new Set();
const custoDe = xs => { const t = { dia: 0, gold: 0 }; for (const x of xs) if (x && x.anuncio) t[x.anuncio.cur] += x.anuncio.price; return t; };
const custo = st => custoDe(st.party.flatMap(p => [H.get(p), ...Object.values(st.heroes[p].eq).map(i => I.get(i))]));
/** Quanto as compras passam do saldo; 0 quando dá para pagar tudo. */
const passa = t => Math.max(0, t.dia - SALDO.dia) + Math.max(0, t.gold - SALDO.gold);
function noSaldo(c, r) {
  if (!r.ok || !passa(custo(c.st))) return r.ok;
  const x = c.hid != null ? H.get(c.hid) : c.iid != null ? I.get(c.iid) : null, an = x && x.anuncio;
  if (an && caros.length < 3 && !jaCaros.has(an.id)) caros.push(`${c.d}: rende ${pct(r.g)}, mas custa ${an.price.toLocaleString('pt-BR')} ${an.cur === 'dia' ? 'diamantes' : 'de ouro'} e sobram ${(SALDO[an.cur] - custo(atual.st)[an.cur]).toLocaleString('pt-BR')}.`);
  if (an) jaCaros.add(an.id); // uma linha por anúncio, não uma por dupla de habilidades
  return false;
}

let atual = null;
(async () => {
  await lembrar();
  atual = novo(inicial(), 'hoje');
  const s0 = setup(atual.st), mx = S.prog.max, base9 = x => Math.floor(x / 10) * 10 + 9, fase9 = x => Math.max(9, 10 * Math.round((x - 9) / 10) + 9);
  if (!FARM) { const fs9 = [110, 100, 90, 80, 70, 60, ...(REAL ? [50, 40, 30, 20, 10] : [])].map(d => base9(mx - d - 1)).filter(x => x > 0); /* quem carrega no nível real chega a farmar perto da fronteira */ if (!fs9.length) fs9.push(Math.max(0, mx - 1)); // conta nova: ainda não há 60 fases para trás
    const r = await Promise.all(fs9.map(async f => xpm(await lutar(s0, f, 0, 6, 5)) * g.ev(`typeof xpFrontMul==='function'?xpFrontMul(${f},${mx}):1`))); FARM = fs9[r.indexOf(Math.max(...r))]; }
  // O chefe que separa um time do outro é o primeiro que o time ainda não vence sempre. Com todos a 100% (ou a 0% de dano)
  // toda troca parecia empate: metade das contas era analisada só pelo farm.
  // Vai até 120 fases acima e pede menos de 70% de vitória: perto de 100% não sobra espaço para a troca boa aparecer (Brax, 19/12).
  const pedido = PUSH;
  // A 1ª chamada varre os 17 chefes; as seguintes partem do chefe anterior e andam de 10 em 10 (a vitória cai com a fase).
  let kParede = null;
  const acharParede = async () => {
    if (!pedido) { const bs = Array.from({ length: 17 }, (_, i) => -40 + i * 10).map(d => base9(mx + d - 1)).filter(x => x > 0), s = setup(atual.st);
      const r = [], vit = async i => { if (!r[i]) r[i] = await lutar(s, bs[i], 0, 16, 5); return med(r[i].map(x => x.win)); };
      let k;
      if (kParede === null || kParede >= bs.length) {
        await Promise.all(bs.map((_, i) => vit(i)));
        k = r.findIndex(v => med(v.map(x => x.win)) < .7); if (k < 0) k = bs.length - 1;
      } else {
        k = kParede;
        while (k > 0 && (await vit(k - 1)) < .7) k--; // a revisão pode ter piorado o time
        while (k < bs.length - 1 && (await vit(k)) >= .7) k++;
        await vit(k); if (k > 0) await vit(k - 1);
      }
      kParede = k;
      if (k > 0 && med(r[k].map(x => 1 - (x.bf || 0))) < .1) k--; // nem arranha: o anterior ainda diz mais
      // Salto de "vence quase sempre" para "nunca vence" (MITH_2, 19/12): o anterior, abaixo de 95%, separa melhor; o 2º chefe (+10) segue medindo a vida.
      else if (k > 0 && med(r[k].map(x => x.win)) < .05 && med(r[k - 1].map(x => x.win)) < .95) k--;
      PUSH = bs[k]; }
    if (PUSH2 !== PUSH + 10) { PUSH2 = PUSH + 10; atual.L = {}; console.log(`  chefes ${PUSH} e ${PUSH2} (${seg()})`); }
  };
  await acharParede();
  console.log(`${REAL ? 'Cada um no seu nível' : `Nível ${NIV} para todos`} · farm ${FARM} · chefes ${PUSH} e ${PUSH2} · peças testadas no mínimo a +${RF} (${seg()})`);
  const pega = (v, nv, todos) => (v === 'novos' ? nv : v === 'todos' ? todos : v === 'nada' ? [] : v.split(',').map(Number));
  // Peça em herói do banco também está livre, menos a de quem joga em outra equipe ou está em expedição.
  const outras = new Set([S.gbt, S.twt, S.pvp && S.pvp.atk, S.pvp && S.pvp.def, ...(Array.isArray(S.presets) ? S.presets.map(x => x && x.ids) : [])].flatMap(t => (Array.isArray(t) ? t.map(Number) : [])));
  const livre = i => !i.eq || (!S.party.includes(i.eq) && !outras.has(i.eq) && !!H.get(i.eq) && !H.get(i.eq).ex);
  // Raridade baixa nem luta, conforme a conta. --minr muda (0 = testa todas); id pedido na mão sempre testa.
  const minr = opt('minr', CORTES ? null : 0), noTime = S.party.filter(p => H.get(p));
  // Regra do dono: só de Épico para cima. Falta Épico para os 5 (naquele espaço, ou personagens diferentes)? Vale o corte de antes:
  // Item: o corte é por espaço. Sai a peça abaixo da pior que o time usa ali, ou que tem 8 de raridade maior na frente
  // (5 heróis e 3 de folga). Nunca corta de Épico para cima: no começo da conta um Comum ainda pode ser o melhor.
  const minI = Object.fromEntries(SLOTS.map(s => { const r = S.items.filter(i => i.s === s && !i.anuncio).map(i => i.r).sort((a, b) => b - a);
    return [s, minr !== null ? +minr : (r[4] ?? 0) >= 3 ? 3 : Math.min(3, Math.max(r[7] ?? 0, Math.min(...noTime.map(p => { const i = I.get(H.get(p).eq[s]); return i ? i.r : 0; }))))]; }));
  const minH = minr !== null ? +minr : new Set(S.heroes.filter(h => h.r >= 3).map(h => h.a)).size >= 5 ? 3 : Math.max(0, Math.min(...noTime.map(p => H.get(p).r)) - 1);
  const piorUsada = Object.fromEntries(SLOTS.map(s => [s, Math.min(...noTime.map(p => { const i = I.get(H.get(p).eq[s]); return i ? i.r : 0; }))]));
  const fraco = { i: [], h: [] }, filtra = (ids, M, min, f, v) => (/^[\d,]+$/.test(v) ? ids : ids.filter(i => M.get(i).r >= min(M.get(i)) || (f.push(i), false)));
  let itens = new Set(pega(opt('itens', 'novos'), S.items.filter(i => livre(i) && (i.nw || (!MERCADO && i.r >= Math.min(3, piorUsada[i.s])))).map(i => i.id), S.items.filter(livre).map(i => i.id)));
  let pedidos = pega(opt('herois', 'novos'), S.heroes.filter(h => (h.nw || !MERCADO) && !S.party.includes(h.id) && !emExpedicao(h)).map(h => h.id), S.heroes.filter(h => !S.party.includes(h.id) && !emExpedicao(h)).map(h => h.id));
  for (const i of itens) if (!I.get(i)) throw new Error('item não está no save: ' + i);
  for (const h of pedidos) if (!H.get(h)) throw new Error('herói não está no save: ' + h);
  itens = new Set(filtra([...itens], I, i => minI[i.s], fraco.i, opt('itens', 'novos'))); pedidos = filtra(pedidos, H, () => minH, fraco.h, opt('herois', 'novos'));
  console.log(`Sem teste por raridade baixa: ${fraco.i.length} itens (mínimo ${SLOTS.map(s => SLOTN[s] + ' ' + RAR[minI[s]]).join(', ')}) e ${fraco.h.length} heróis (abaixo de ${RAR[minH]})`);
  const { ids: herois, fora } = semDominados(pedidos, minr === null);
  console.log(`${itens.size} itens · ${pedidos.length} heróis (${fora.size} cópias mais fracas de outro igual)`);
  const feitas = [], visto = new Map();
  const anota = (ops, chave) => { for (const c of ops) if (c.r) { const k = c[chave], o = visto.get(chave + k); if (!o || c.etapa > o.etapa || (c.etapa === o.etapa && c.r.g > o.r.g)) visto.set(chave + k, c); } };

  // Antes dos heróis e de novo depois deles: a dupla certa vale mais que muita peça, e muda conforme o time.
  let ruins = null, habVisto = ''; // habVisto: o time em que as habilidades já foram testadas por último
  const acertarHab = async (rot, voltas) => {
    if (MERCADO || TIMES || SO === 'itens') return false; let mudou = false;
    for (let volta = 1; volta <= voltas; volta++) {
      // Dupla que já foi muito mal não luta de novo.
      const ops = opcoesHab(atual.st).filter(c => !ruins || !ruins.has(c.d)); if (!ops.length) break;
      const top = await etapas(atual, ops, `${rot} volta ${volta}`, volta === 1 ? [[1, 8, 4], [3, 20, 10], [6, 48, 20]] : [[2, 14, 14], [4, 32, 32], [8, 64, 64]], volta === 1 ? [5, 2] : [4, 2]);
      ruins = ruins || new Set(); for (const c of ops) if (c.etapa < 1 && c.r.g <= -0.1) ruins.add(c.d);
      habVisto = JSON.stringify(setup(atual.st)); const boas = top.filter(c => c.r.g > 0.012); if (!boas.length) break;
      const pac = clone(atual.st), usa = new Set(), ds = [];
      for (const c of boas) { if (usa.has(c.mexe[0])) continue; usa.add(c.mexe[0]); c.ap(pac); ds.push(c); }
      const tent = [...(ds.length > 1 ? [novo(pac, ds.map(c => c.d).join('\n    '), { pac: ds })] : []), ...boas.slice(0, 3)];
      let ok = false;
      for (const c of tent) { const r = await confirmar(atual, c);
        console.log(`  ${r.ok ? 'ENTRA' : 'não confirmou'}: ${c.d} (${pct(r.g)} ± ${(r.ep * 100).toFixed(1)}) (${seg()})`);
        if (r.ok) { feitas.push({ d: c.d, r }); atual = novo(c.st, 'habilidades'); ok = mudou = true; break; } }
      if (!ok) break;
    }
    return mudou;
  };
  // O Mercado (que tem preço), os times prontos e "só heróis" (que não mexe nas peças) seguem na busca de um por vez.
  const INTEIRO = !UM_POR_VEZ && !TIMES && !MERCADO && SO !== 'herois';
  if (!INTEIRO) { await acertarHab('habilidades', 2); await acharParede(); }
  let entrouHeroi = false; const poucoGanho = [], semTreino = new Set(), NIVEIS_BAIXO = 10, GANHO_BAIXO = 0.05;
  // Uma linha por herói: a última medida dele é a que vale.
  const pouco = x => { const k = poucoGanho.findIndex(y => y.split(':')[0] === x.split(':')[0]); if (k >= 0) poucoGanho.splice(k, 1); poucoGanho.push(x); };
  const rendePouco = (p, sai, rende, precisa) => `${nomeH(p)}: rende só ${Math.max(0, Math.floor(rende * 100))}% a mais que ${nomeH(sai)} no mesmo nível, mas está no nível ${NIVEL_REAL.get(p) || 1} (o outro no ${NIVEL_REAL.get(sai) || 1}). Com essa diferença de nível, precisaria render ${Math.ceil(precisa * 100 - 1e-9)}%: fica de fora.`;
  const nivelPaga = (c, r) => {
    const sai = atual.st.party.find(p => !c.st.party.includes(p)), nE = NIVEL_REAL.get(c.hid) || 1, nS = sai ? NIVEL_REAL.get(sai) || 1 : 1;
    const precisa = Math.min(0.15, GANHO_BAIXO + 0.001 * (nS - nE));
    if (r.ok && sai && nS - nE >= NIVEIS_BAIXO && r.g < precisa) { r.ok = false;
      pouco(rendePouco(c.hid, sai, r.g, precisa)); }
  };
  // Conta nova troca vários heróis de uma vez: repete enquanto um herói novo ainda ajudar.
  for (let vez = 1, fila = TIMES || INTEIRO ? [] : herois; vez <= 3 && fila.length; vez++) {
    const herois = fila; fila = [];
    // A cópia mais forte de cada personagem testa todas as duplas; as outras só as 3 melhores dela.
    const forca = h => h.r * 100 + med(h.b), porA = new Map();
    for (const id of herois) { const h = H.get(id), m = porA.get(h.a); if (!m || forca(h) > forca(H.get(m))) porA.set(h.a, id); }
    const chefes = [...porA.values()], resto = herois.filter(i => !chefes.includes(i));
    const ops = opcoesHeroi(atual.st, chefes); // Duas lutas não bastam para dispensar ninguém: as 2 melhores duplas de cada herói seguem para a 2ª etapa.
    let top = await etapas(atual, ops, 'heróis', EH, [2]); anota(ops, 'hid');
    if (resto.length) { const boas = new Set();
      for (const a of porA.keys()) ops.filter(c => H.get(c.hid).a === a).sort((x, y) => y.etapa - x.etapa || y.r.g - x.r.g).slice(0, 3).forEach(c => boas.add(c.dupla));
      const o2 = opcoesHeroi(atual.st, resto, boas); if (o2.length) { const t2 = await etapas(atual, o2, 'outras cópias'); anota(o2, 'hid'); top = top.concat(t2).sort((x, y) => y.r.g - x.r.g); } }
    for (const c of top.filter(c => c.r.g > 0.012).slice(0, 3)) { const r = await confirmar(atual, c); c.conf = r;
      // Herói mais baixo que quem sai só entra se a diferença no mesmo nível pagar o tempo de upar de novo (pedido do dono, 19/12):
      // 5% mais 0,1% por nível de diferença, até 15%.
      nivelPaga(c, r);
      console.log(`  ${r.ok ? 'ENTRA' : 'não confirmou'}: ${c.d} (${pct(r.g)} ± ${(r.ep * 100).toFixed(1)})`);
      r.ok = noSaldo(c, r); if (r.ok) { feitas.push({ d: c.d, r }); atual = novo(c.st, 'com herói'); entrouHeroi = true;
        fila = herois.filter(i => !atual.st.party.includes(i) && (ops.some(x => x.hid === i && (x.etapa >= 1 || x.r.g > 0)) || top.some(x => x.hid === i))); break; } }
  }
  if (entrouHeroi) { await acertarHab('habilidades do time novo', 1); await acharParede(); }

  // Peças: montagens sorteadas dizem quanto vale cada atributo em cada herói, e as melhores montagens da conta lutam de verdade.
  g.ctx.__ids = S.items.map(i => i.id);
  const CONJ = JSON.parse(g.ev("JSON.stringify(typeof setKeyOf==='function'?Object.fromEntries(__ids.map(i=>[i,setKeyOf(itemMap.get(i))||''])):{})"));
  const AT = Object.fromEntries(S.items.map(i => [i.id, atributos(i, RF)]));
  let semente = 20261219; const sorteio = () => { semente = (semente * 1103515245 + 12345) % 2147483648; return semente / 2147483648; };
  const eqDe = st => Object.fromEntries(st.party.map(p => [p, st.heroes[p].eq])), comEq = (st, eq) => { const z = clone(st); for (const p of z.party) z.heroes[p].eq = clone(eq[p]); return z; };
  let dist = null;
  const distribuir = async (volta, n) => {
    const usadas = [...Object.values(DE_HOJE), ...Object.values(atual.st.heroes)].flatMap(h => Object.values(h.eq));
    const pool = Object.fromEntries(SLOTS.map(s => [s, [...new Set([...itens, ...usadas])].filter(i => i && I.get(i).s === s)]));
    // Com anúncios na lista, a montagem que não cabe no saldo desce até caber; sem anúncio, nada muda.
    const herois = custoDe(atual.st.party.map(p => H.get(p))), falta = !MERCADO ? null : eq => { const t = custoDe(atual.st.party.flatMap(p => Object.values(eq[p]).map(i => I.get(i)))); return passa({ dia: t.dia + herois.dia, gold: t.gold + herois.gold }); };
    dist = criar({ time: atual.st.party, pool, at: AT, conj: CONJ, sorteio, falta });
    const centro = eqDe(atual.st), amostras = await Promise.all(Array.from({ length: n }, async (_, k) => {
      const eq = dist.sortear(centro, volta === 1), [f, p, q] = await umaDeCada(setup(comEq(atual.st, eq)), [FARM, PUSH, PUSH2], 3000000 + volta * 100000 + k * 3);
      return { eq, y: [f.win ? f.x / f.d : 0, ponto(p), ponto(q)] }; }));
    const ritmo = med(amostras.map(a => a.y[0])) || 1; for (const a of amostras) a.y[0] /= ritmo; // farm em proporção, como no ganho
    dist.aprender(amostras);
    const ops = dist.candidatos(centro).map((eq, k) => novo(comEq(atual.st, eq), `montagem ${k + 1}`)).filter(c => !passa(custo(c.st))); if (!ops.length) return false;
    const top = await etapas(atual, ops, `peças volta ${volta}`, [[2, 8, 6], [6, 32, 16], [12, 96, 48]]);
    for (const c of top.slice(0, 2)) { if (c.r.g <= 0.012) break; const r = await confirmar(atual, c);
      console.log(`  ${r.ok ? 'ENTRA' : 'não confirmou'}: ${c.d} (${pct(r.g)} ± ${(r.ep * 100).toFixed(1)}) (${seg()})`);
      r.ok = noSaldo(c, r); if (r.ok) { feitas.push({ d: c.d, r }); atual = novo(c.st, 'peças'); return true; } }
    return false;
  };
  // O time inteiro de uma vez: heróis, habilidades e peças juntos (equipe.js), em rodadas, até uma não achar mais nada.
  // Substitui a busca de um herói por vez e a de peças, que travavam: em contas já "sem trocas" ela achou de 15% a 40% (26/12).
  const xDe = st => ({ time: st.party.slice(), ab: Object.fromEntries(st.party.map(p => [p, st.heroes[p].ab.slice()])), eq: eqDe(st) });
  const nomes = ids => ids.map(p => AG[H.get(p).a].n).join(', ');
  let equipe = null, ampla = null, fino = false, kLote = 0, kFora = 0, ritmo = 0, falhas = 0; const naEquipe = new Set();
  // Tudo que já lutou, para a conta que olha só o time atual não começar do zero.
  const vistas = [], ensina = v => { vistas.push(...v); equipe.aprender(v); };
  /** A conta só do time atual. Com heróis de fora no meio, ela repartia as lutas entre centenas de times e parava em peças piores: na conta 1 achava metade do ganho. */
  const abrirFino = () => {
    ampla ||= equipe; fino = true; abrirEquipe(); const hoje = atual.st.party.slice().sort().join(), v = vistas.filter(({ x }) => x.time.slice().sort().join() === hoje);
    for (const parte of [v.filter(l => (l.n || 1) === 1), v.filter(l => (l.n || 1) !== 1)]) if (parte.length) equipe.aprender(parte);
  };
  const abrirEquipe = () => {
    // Todas as cópias que não perdem em tudo entram: raridade engana. Só um bolo de várias contas passa do limite, e aí ficam as mais raras de cada um.
    const por = new Map(), so = fino || SO === 'itens', casa = new Set([...atual.st.party, ...(so ? [] : S.party.filter(p => H.get(p)))]), forca = i => (casa.has(i) ? 1e4 : 0) + H.get(i).r * 100 + med(H.get(i).b);
    for (const i of new Set([...casa, ...(so ? [] : herois)])) por.set(H.get(i).a, [...(por.get(H.get(i).a) || []), i]);
    let cabe = 9; while (cabe > 1 && quantosTimes([...por.values()].map(v => Math.min(cabe, v.length)), atual.st.party.length) > 150000) cabe--;
    const usadas = Object.values(DE_HOJE).flatMap(h => Object.values(h.eq)), pecas = [...new Set([...itens, ...usadas])].filter(Boolean), fixas = SO === 'itens' ? Object.fromEntries(atual.st.party.map(p => [p, atual.st.heroes[p].ab])) : {};
    const gente = [...por.values()].flatMap(v => v.sort((x, y) => forca(y) - forca(x)).filter((i, k) => k < cabe || casa.has(i))).map(id => ({ id, a: H.get(id).a, fn: AG[H.get(id).a].fn, n: AG[H.get(id).a].ab.length, ...(CARREGA.has(id) ? { g: 'carrega' } : {}) })); gente.forEach(h => naEquipe.add(h.id));
    equipe = criarEquipe({ herois: gente, pool: Object.fromEntries(SLOTS.map(s => [s, pecas.filter(i => I.get(i).s === s)])), at: AT, conj: CONJ, sorteio, tamanho: atual.st.party.length, fixas });
  };
  // Cada um na vaga que tem hoje (quem saiu numa rodada e voltou na outra também); quem entra pega as que sobram. O pet é da vaga.
  const VAGA_HOJE = inicial().party;
  const montar = (st0, { time, ab, eq }) => {
    const z = { ...clone(st0), heroes: {} }, falta = new Set(time), poe = (de, k) => { if (!z.party[k] && falta.has(de[k])) { z.party[k] = de[k]; falta.delete(de[k]); } };
    z.party = st0.party.map(() => 0); for (const de of [VAGA_HOJE, st0.party]) st0.party.forEach((_, k) => poe(de, k)); const entra = [...falta]; z.party = z.party.map(p => p || entra.shift());
    z.saiu = [...new Set([...st0.saiu, ...st0.party, ...S.party.filter(p => H.get(p))])].filter(p => !z.party.includes(p));
    // A ordem das duas habilidades conta no jogo, e a busca só escolhe a dupla: se é a mesma, fica na ordem que já estava.
    const mesma = (a, b) => a && a.slice().sort().join() === b.slice().sort().join();
    z.party.forEach((p, k) => { const h = st0.heroes[p] || DE_HOJE[p]; z.heroes[p] = { ab: mesma(h && h.ab, ab[p]) ? h.ab.slice() : ab[p], eq: eq[p], pt: st0.heroes[st0.party[k]].pt }; }); return z; };
  const parede = () => PUSH + 5; // perto de onde o time atual empata com o chefe
  const lote = async xs => {
    // Cada time luta com dois chefes perto da força dele: contra um chefe que ele sempre vence, ou que nem arranha, não se aprende nada.
    const st0 = atual.st, ys = await Promise.all(xs.map(async x => { const s = setup(montar(st0, x)), sd = 5000000 + 3 * kLote++, f1 = fase9(x.forca ?? parede() - 40), [f, a] = await umaDeCada(s, [FARM, f1], sd), e1 = forcaDaLuta(f1, a), feia = !a.win && a.bf > .85, f2 = fase9(feia ? f1 - 45 : e1), [b] = await umaDeCada(s, [f2], sd + 2), e2 = forcaDaLuta(f2, b);
      return { x, farm: f.win ? f.x / f.d : null, forca: feia ? e2 : (e1 + e2) / 2 }; }));
    if (!ritmo) { const v = ys.filter(y => y.farm).map(y => y.farm); if (v.length) ritmo = med(v); }
    ys.forEach(y => { if (y.farm) y.farm /= ritmo; });
    ensina(ys); const v = ys.map(y => y.forca).sort((a, b) => b - a); console.log(`  time inteiro: força média ${med(v).toFixed(0)}, melhores ${med(v.slice(0, 10)).toFixed(0)} (hoje ~${parede()}) (${seg()})`); };
  // As lutas dos candidatos também ensinam, e valem mais: são dezenas por time, no farm e nos dois chefes.
  const ensinar = ops => ensina(ops.filter(c => c.r).map(c => { const { f, p, q } = c.L[0], g = f.filter(r => r.win), raso = med(p.map(ponto)) < .12;
    return { x: xDe(c.st), farm: g.length && ritmo ? med(g.map(r => r.x / r.d)) / ritmo : null, forca: raso ? forcaDe(PUSH, med(p.map(ponto))) : med([...p.map(r => forcaDaLuta(PUSH, r)), ...q.map(r => forcaDaLuta(PUSH2, r))]), n: Math.min(30, (p.length + q.length) / 2), nFarm: Math.min(8, g.length) }; }));
  // Prova final. Na dúvida (parece bom, mas a margem ainda não deixa afirmar) luta o triplo, em vez de jogar fora um ganho de 8%.
  // Herói que ainda precisa de treino também luta o triplo: um +16% de sorte, que era +8%, custaria o treino dele à toa.
  const nivel = p => NIVEL_REAL.get(p) || 1;
  /** Quem entra e no lugar de quem: o mesmo personagem primeiro, e o resto pela ordem do nível. */
  const pares = (st0, st) => {
    const desce = l => l.sort((x, y) => nivel(y) - nivel(x)), entra = desce(st.party.filter(p => !st0.party.includes(p))), sai = desce(st0.party.filter(p => !st.party.includes(p))), v = [];
    for (const p of entra.slice()) { const q = sai.find(x => H.get(x).a === H.get(p).a); if (q) { v.push([p, q]); sai.splice(sai.indexOf(q), 1); entra.splice(entra.indexOf(p), 1); } }
    return [...v, ...entra.map((p, k) => [p, sai[k]])]; };
  const treina = (st0, st) => pares(st0, st).filter(([p, q]) => !S.party.includes(p) && nivel(q) - nivel(p) >= NIVEIS_BAIXO);
  const provar = async c => { let r = await confirmar(atual, c);
    if (r.ok ? treina(atual.st, c.st).length : r.g > Math.max(0.02, r.ep)) { const N = CONF.map(x => 3 * x), b = r.b; await Promise.all([ate(atual, N, b), ate(c, N, b)]); r = ganho(c, atual, b); r.ok = r.g > Math.max(0.012, 2.3 * r.ep); }
    if (c.fix !== 1 && c.hid) nivelPaga(c, r); c.conf = r; console.log(`  ${r.ok ? 'ENTRA' : 'não confirmou'}: ${c.d} (${pct(r.g)} ± ${(r.ep * 100).toFixed(1)}) (${seg()})`); return r; };
  const POR = 8 * Math.max(2, Math.round(12 * Math.min(1, ESFORCO))), titulo = (z, st) => { const s = z.party.filter(p => !st.party.includes(p)); return s.length ? `time com ${nomes(s)} no lugar de ${nomes(st.party.filter(p => !z.party.includes(p)))}` : 'peças e habilidades do time'; };
  // Herói bem abaixo no nível só entra se pagar o treino, também quando entram dois ou três juntos: o que ele rende é a
  // diferença para o melhor time que não precisa de treino, e não o ganho do pacote todo. Quem não paga sai das próximas propostas, e o melhor
  // time sem ele (o que volta daqui) é o próximo a fazer a prova.
  const pagos = new Set(); let kTreino = 0;
  const treinoPaga = async (c, r, top) => {
    const st0 = atual.st, topo = Math.max(...st0.party.map(nivel)), passou = [];
    for (const [p, sai] of treina(st0, c.st)) { if (pagos.has(p)) continue;
      const precisa = Math.min(0.15, GANHO_BAIXO + 0.001 * (nivel(sai) - nivel(p))), b = 600011 + 1009 * kTreino++; let rende = r.g, sem = null;
      if (rende >= precisa) { // o pacote todo passa: falta saber quanto disso é dele
        // Sem ele e sem outro que também precise de treino: trocar um nível 1 por outro nível 1 não economiza nada.
        const nao = [...naEquipe].filter(q => q === p || (!c.st.party.includes(q) && !st0.party.includes(q) && !S.party.includes(q) && !pagos.has(q) && topo - nivel(q) >= NIVEIS_BAIXO));
        const outros = [...equipe.candidatos({ geral: 4, farm: 0, chefe: 0, sem: nao }).slice(0, 4).map(x => montar(st0, x)), ...top.filter(x => !treina(st0, x.st).length).slice(0, 2).map(x => x.st)].map(st => novo(st, titulo(st, st0)));
        await Promise.all([atual, c, ...outros].map(o => ate(o, [12, 96, 48], b))); outros.forEach(o => { o.r = ganho(o, atual, b); }); outros.sort((x, y) => y.r.g - x.r.g);
        if (outros.length) { sem = outros[0]; await Promise.all([c, sem].map(o => ate(o, [28, 320, 128], b))); rende = Math.min(rende, -ganho(sem, c, b).g); } // o melhor sem ele, de novo e com mais lutas
      }
      console.log(`  ${nomeH(p)}: rende ${pct(rende)} contra o melhor time sem ele; precisa de ${pct(precisa)} (${seg()})`);
      if (rende >= precisa) { passou.push(p); continue; }
      equipe.barrar(p); semTreino.add(p); visto.delete('hid' + p); pouco(rendePouco(p, sai, rende, precisa)); return { sem };
    }
    passou.forEach(p => pagos.add(p)); return null;
  };
  const deFora = () => (fino ? [] : [...naEquipe]).filter(p => !atual.st.party.includes(p) && !semTreino.has(p));
  // Cada herói de fora no lugar de um de hoje, com as peças repartidas de novo: com as de quem saiu, todos pareciam 70% piores.
  const umDeFora = () => deFora().flatMap(p => equipe.candidatos({ geral: 0, farm: 0, chefe: 0, pedidos: [{ com: [p], de: atual.st.party }] }));
  // Quem já perdeu na prova não volta a ocupar vaga de finalista: lá ele só parecia bom por sorte.
  const reprovados = new Set();
  const opcoesTime = xs => { const st0 = atual.st, iguais = new Set([JSON.stringify(setup(st0))]), ops = [];
    for (const x of xs) { const st = montar(st0, x), k = JSON.stringify(setup(st)); if (iguais.has(k) || reprovados.has(k)) continue; iguais.add(k); const e = st.party.filter(p => !st0.party.includes(p)), s = st0.party.filter(p => !st.party.includes(p));
      ops.push(novo(st, titulo(st, st0), e.length === 1 ? { hid: e[0], dupla: `${H.get(e[0]).a}>${s[0]}>${st.heroes[e[0]].ab.join('')}`, fix: 1 } : {})); }
    return ops; };
  const procurarTime = async (rodada, primeira) => {
    await ate(atual, [6, 0, 0], 0); ritmo = ritmo || med(atual.L[0].f.slice(0, 6).filter(r => r.win).map(r => r.x / r.d)) || 0; const eu = { ...xDe(atual.st), forca: parede() };
    const LOTES = primeira ? (fino ? 8 : 10) : 4, local = n => Array.from({ length: n }, () => ({ ...equipe.perto(eu, 0, .3), forca: parede() - 10 }));
    if (primeira) await lote([...Array.from({ length: POR }, () => equipe.perto(eu)), ...Array.from({ length: fino || SO === 'itens' ? 0 : POR }, equipe.aoAcaso)]);
    // Um terço dos times leva um herói de fora, em rodízio: sem isso, quem foi mal nas primeiras lutas quase não era mais testado (a Ellie da conta 1, que rendia +70%).
    // Outra parte fica nos heróis de hoje, mais nas rodadas seguintes: acertar as peças de um time pede muitas lutas dele.
    const fora = deFora(), rodizio = n => (fora.length ? Array.from({ length: n }, () => [fora[kFora++ % fora.length]]) : []), atuais = n => Array(n).fill(atual.st.party);
    for (let i = 1; i <= LOTES && haTempo(); i++) await lote([...equipe.propor(POR * 3 / 4, !primeira || i > LOTES * .7 ? .5 : 1, primeira ? [...rodizio(POR / 4), ...atuais(POR / 8)] : [...rodizio(POR / 8), ...atuais(POR / 2)]), ...local(POR / 4)]);
    const st0 = atual.st, ops = opcoesTime([...umDeFora(), ...equipe.candidatos(), ...equipe.vizinhos(eu, 24)]);
    const top = await etapas(atual, ops, `${fino ? 'só o time atual' : 'time inteiro'}, rodada ${rodada}, ${equipe.times} times`, [[2, 12, 6], [6, 32, 16], [12, 96, 48]]);
    await ate(atual, [48, 384, 192], 0); for (const c of ops) if (c.r) c.r = ganhoLivre(c, atual, 0); top.sort((x, y) => y.r.g - x.r.g); anota(ops.filter(c => c.hid), 'hid'); ensinar(ops);
    for (const c of top.slice(0, 5)) console.log(`    ${pct(c.r.g)} ± ${(c.r.ep * 100).toFixed(1)} ${c.d}`);
    let barrou = false; const fila = top.slice();
    for (let provas = 0; provas < 4 && fila.length; ) {
      const c = fila.shift(); if (c.st.party.some(p => semTreino.has(p))) continue; if (c.r.g + c.r.ep <= 0.012) break;
      const r = await provar(c); provas++; if (!r.ok) { reprovados.add(JSON.stringify(setup(c.st))); if (provas >= 3 && !barrou) break; continue; }
      const nao = await treinoPaga(c, r, top); if (nao) { barrou = true; if (nao.sem) fila.unshift(nao.sem); continue; }
      feitas.push({ d: c.d, r }); atual = novo(c.st, 'time inteiro'); await acharParede(); for (const k of [...visto.keys()]) if (k.startsWith('hid') && naEquipe.has(+k.slice(3))) visto.delete(k); return true; }
    return barrou;
  };
  const restam = () => (haTempo() ? ORC - lutas : 0), ehCopia = i => !atual.st.party.includes(i) && atual.st.party.some(p => H.get(p).a === H.get(i).a);
  const buscaCompleta = async () => {
    // Primeiro as outras cópias de quem está no time: a mesma vaga, as mesmas habilidades e peças. Uma por vez, até nenhuma melhorar.
    if (SO !== 'itens') for (let k = 0; k < 5 && haTempo(); k++) {
      const copias = herois.filter(ehCopia); if (!copias.length) break;
      const duplas = new Set(atual.st.party.map(p => `${H.get(p).a}>${p}>${atual.st.heroes[p].ab.join('')}`)), ops = opcoesHeroi(atual.st, copias, duplas), top = await etapas(atual, ops, `outras cópias ${k + 1}`); anota(ops, 'hid'); let entrou = false;
      for (const c of top.slice(0, 3)) { if (c.r.g <= 0.012) break; const r = await provar(c); if (r.ok) { feitas.push({ d: c.d, r }); atual = novo(c.st, 'outra cópia'); await acharParede(); entrou = true; break; } }
      if (!entrou) break;
    }
    abrirEquipe(); let rodada = 0, jaAberta = null; const rodadas = async (guarda = 0) => { falhas = 0; for (let k = 0; k < 7 && falhas < (fino || SO === 'itens' ? 3 : 2) && (!k && !rodada || restam() >= 4000 + guarda); k++) if (await procurarTime(++rodada, !k && equipe !== jaAberta)) falhas = 0; else falhas++; jaAberta = equipe; };
    // Primeiro quem luta; metade das lutas fica para acertar as peças e as habilidades desses cinco.
    await rodadas(SO === 'itens' ? 0 : ORC * .5); if (SO !== 'itens' && restam() >= 4000) { abrirFino(); await rodadas(); }
    if (SO !== 'itens' && restam() >= 2000 && await acertarHab('habilidades', 2)) { await acharParede(); await rodadas(); }
    // Se a última rodada trocou o time, quem ficou de fora ainda não lutou contra ele.
    const fina = equipe; if (ampla) { equipe = ampla; fino = false; }
    const resto = SO === 'itens' || RAPIDO || !comFolga() ? [] : opcoesTime(umDeFora()).filter(c => !visto.has('hid' + c.hid));
    if (resto.length) { await etapas(atual, resto, 'quem ficou de fora', [[2, 12, 6], [6, 32, 16]]); anota(resto, 'hid'); }
    equipe = fina;
  };
  if (TIMES) {
    const ops = TIMES.map((t, k) => { const st = inicial(); st.saiu = st.party.filter(p => !t.party.includes(p)); Object.assign(st, cheias(t.party)); const de = st.heroes; st.heroes = {};
      for (const p of st.party) { const h = H.get(p), x = t.heroes[p] || {}, v = de[p] || { ab: h.ab.slice(), eq: h.eq, pt: h.pt || '' };
        st.heroes[p] = { ab: (x.ab || v.ab).slice(), eq: Object.fromEntries(SLOTS.map(s => [s, (x.eq || {})[s] ?? (v.eq[s] || 0)])) /* 0 é vaga vazia de propósito: a peça saiu da conta */, pt: x.pt ?? v.pt }; }
      return novo(st, `time ${k + 1}`); });
    let melhor = args.includes('--sempre') ? ops[0] : null;
    if (!melhor) for (const c of ops) { c.r = await confirmar(atual, c); console.log(`  ${c.r.ok ? 'melhora' : 'não melhora'}: ${c.d} (${pct(c.r.g)} ± ${(c.r.ep * 100).toFixed(1)})`); if (c.r.ok && (!melhor || c.r.g > melhor.r.g)) melhor = c; }
    if (melhor) { atual = novo(melhor.st, melhor.d); feitas.push({ d: melhor.d, r: melhor.r || {} }); }
  } else if (INTEIRO) await buscaCompleta();
  else if (SO !== 'herois' && (itens.size || !MERCADO)) {
    // Com outras peças a melhor dupla pode ser outra, e vice-versa: uma coisa puxa a outra até nenhuma melhorar.
    for (let volta = 1, ciclo = 1; ciclo <= 3 && (ciclo === 1 || haTempo()); ciclo++) {
      let entrou = false;
      for (let k = 0; k < 3 && (k === 0 || haTempo()); k++) { const ok = await distribuir(volta++, 400 * ESFORCO); if (ok) { entrou = true; await acharParede(); } else if (volta > 2) break; }
      if (!entrou && ciclo > 1) break;
      if (!haTempo()) break;
      if (CORTES && habVisto === JSON.stringify(setup(atual.st))) break; // mesmo time de antes: as mesmas lutas dariam a mesma resposta
      ruins = null; if (!(await acertarHab(`habilidades com as peças novas ${ciclo}`, 2))) break;
      await acharParede();
    }
  }
  // Revisão: cada troca tem que se pagar no time final. O que não paga volta a ser como é hoje (poupa também o refino, e no Mercado a compra).
  const orig = inicial().heroes, minimo = MERCADO ? 0.01 : 0;
  for (let k = 0; k < 2 && !TIMES && feitas.length && (k === 0 || haTempo()); k++) {
    const ops = [], desfaz = (d, ap) => ops.push(novo(ap(atual.st), d, { ap }));
    for (const p of atual.st.party) for (const s of SLOTS) { const o = (orig[p] || { eq: {} }).eq[s]; if (o && o !== atual.st.heroes[p].eq[s]) desfaz(`${AG[H.get(p).a].n} · ${SLOTN[s]}: fica ${nomeI(o)}`, z => comPeca(z, p, o)); }
    for (const p of atual.st.party) if (orig[p] && orig[p].ab.join() !== atual.st.heroes[p].ab.join()) desfaz(`${AG[H.get(p).a].n}: ficam as habilidades de hoje`, z => { z = clone(z); z.heroes[p].ab = orig[p].ab.slice(); return z; });
    if (!ops.length) break;
    const b = 500000 + k * 7; await Promise.all([atual, ...ops].map(c => ate(c, [6, 40, 20], b))); for (const c of ops) c.r = ganho(c, atual, b);
    const inuteis = ops.filter(c => c.r.g > -minimo).sort((x, y) => y.r.g - x.r.g); console.log(`  revisão ${k + 1}: ${inuteis.length} de ${ops.length} trocas parecem não se pagar (${seg()})`);
    let desfez = false;
    // Juntas, duas trocas pequenas podem fazer falta: o pacote luta de novo antes de sair.
    for (let n = inuteis.length; n > 0; n = n > 1 ? Math.ceil(n / 3) : 0) {
      const c = novo(inuteis.slice(0, n).reduce((z, x) => x.ap(z), atual.st), `${n} desfeitas`), r = await confirmar(atual, c);
      if (r.g > -Math.max(minimo, 0.003)) { console.log(`    DESFEITAS ${n} (${pct(r.g)}): ${inuteis.slice(0, n).map(x => x.d).join('; ')}`); atual = novo(c.st, 'revisto'); desfez = true; break; }
    }
    if (!desfez) break;
  }
  // Peça rara parada: em quem ela renderia mais e por que não entrou. Se ali ela ganhar, entra.
  const NOMES = JSON.parse(g.ev("JSON.stringify(Object.assign({},STAT_NAME,Object.fromEntries(Object.entries(ABIL_MODS).map(([k,v])=>[k,v.name])),Object.fromEntries(Object.entries(IDOLS).map(([k,v])=>[k,(/^\\+\\{v\\} de ([^(]+)/.exec(v.d)||[])[1]]).filter(x=>x[1]).map(([k,v])=>[k,v.trim()]))))")), SETN = k => g.ev(`SETS[${JSON.stringify(k)}].n`);
  const paradas = [], conta = (p, k) => SLOTS.filter(s => CONJ[atual.st.heroes[p].eq[s]] === k).length;
  const motivo = (p, iid, sai) => {
    const k = CONJ[sai]; if (k && CONJ[iid] !== k && conta(p, k) === 4) return `desfaz o conjunto ${SETN(k)}`;
    const perde = Object.keys(AT[sai] || {}).map(a => ({ a, n: AT[sai][a] - (AT[iid][a] || 0) })).filter(x => x.n >= .005 && NOMES[x.a]).map(x => ({ ...x, v: x.n * (equipe || dist).peso(p, x.a) })).sort((x, y) => y.v - x.v)[0];
    return perde && perde.v > 0 ? `perde ${perde.n < 1 ? Math.round(perde.n * 100) + '%' : Math.round(perde.n)} de ${NOMES[perde.a].toLowerCase()}` : '';
  };
  for (let vez = 1; vez <= 3 && (equipe || dist) && !RAPIDO && (vez === 1 ? comFolga() : haTempo()); vez++) {
    paradas.length = 0;
    const emUso = new Set(atual.st.party.flatMap(p => Object.values(atual.st.heroes[p].eq))), livresJa = [...itens].filter(i => !emUso.has(i));
    const pior = s => Math.min(...atual.st.party.map(p => (I.get(atual.st.heroes[p].eq[s]) || { r: -1 }).r)), rara = i => I.get(i).r >= 4 || I.get(i).r > pior(I.get(i).s);
    const preve = st => (equipe ? equipe.prever(xDe(st)) : dist.prever(eqDe(st))), base = preve(atual.st), usos = [];
    for (const i of livresJa) for (const p of atual.st.party) { const z = comPeca(atual.st, p, i); usos.push({ i, p, z, v: preve(z) - base }); }
    usos.sort((a, b) => b.v - a.v);
    const n = new Map(), vai = usos.filter(u => { const x = (n.get(u.i) || 0) + 1; n.set(u.i, x); return x <= 2; }).sort((a, b) => rara(b.i) - rara(a.i) || I.get(b.i).r - I.get(a.i).r || b.v - a.v).slice(0, 32); if (!vai.length) break;
    const ops = vai.map(u => novo(u.z, `${AG[H.get(u.p).a].n} · ${SLOTN[I.get(u.i).s]}: entra ${nomeI(u.i)}`, { iid: u.i, p: u.p, mexe: [u.i] }));
    await etapas(atual, ops, `peças paradas ${vez}`, [[4, 24, 12], [10, 72, 36]], [1]); anota(ops, 'iid');
    let entrou = false;
    // Uma linha por peça, a do melhor uso: a que já perdia feio na 1ª etapa é explicada com as lutas de lá.
    const jaFoi = new Set();
    for (const c of ops.filter(c => c.etapa === 1 || (c.r && !podePassar(c))).sort((a, b) => b.r.g - a.r.g)) {
      if (jaFoi.has(c.iid)) continue; jaFoi.add(c.iid);
      if (!entrou && c.r.g > 0.012) { const r = await confirmar(atual, c); console.log(`  ${r.ok ? 'ENTRA' : 'não confirmou'}: ${c.d} (${pct(r.g)} ± ${(r.ep * 100).toFixed(1)}) (${seg()})`);
        if (r.ok && !noSaldo(c, r)) continue; // rende, mas passa do saldo: já está dito em `caros`
        if (r.ok) { feitas.push({ d: c.d, r }); atual = novo(c.st, 'peça parada'); entrou = true; break; } c.r = r; }
      if (!rara(c.iid)) continue;
      const sai = atual.st.heroes[c.p].eq[I.get(c.iid).s], quem = AG[H.get(c.p).a].n, g100 = Math.round(Math.abs(c.r.g) * 100), por = c.r.g < 0 ? motivo(c.p, c.iid, sai) : '';
      const ref = i => `${nomeI(i)}${I.get(i).rf ? ` (+${I.get(i).rf})` : ''}`;
      paradas.push(`${ref(c.iid)}: melhor uso em ${quem}, ${!sai ? 'não muda o resultado' : c.r.g < 0 && g100 >= 1 ? `rende ${g100}% a menos que ${ref(sai)}${por ? ` porque ${por}` : ''}` : `empata com ${ref(sai)} (diferença de ${g100}%, dentro da margem de erro)`}`);
    }
    if (!entrou) break;
  }
  // Cada troca entre contas leva até 4 peças e custa 1 diamante de cada uma. Uma peça só pode abrir uma troca inteira: as que menos
  // fazem falta dão lugar às da própria conta enquanto isso poupar uma troca e o time perder menos que o mínimo por troca.
  let economia = null;
  if (TROCAS && !TIMES && feitas.length && equipe) {
    const MINIMO = 0.02, DUVIDA = 0.02 /* erro da conta ao comparar dois times parecidos */, contaDe = i => Math.floor(i / TROCAS.bloco), pagas = c => +(TROCAS.vagas || {})[c] || 0;
    const pecasDe = st => st.party.flatMap(p => Object.values(st.heroes[p].eq)).filter(Boolean), vindas = st => { const n = new Map(); for (const i of [...st.party, ...pecasDe(st)]) if (contaDe(i)) n.set(contaDe(i), (n.get(contaDe(i)) || 0) + 1); return n; };
    const trocasDe = st => [...vindas(st)].reduce((t, [c, n]) => t + Math.ceil(Math.max(0, n - pagas(c)) / 4), 0), minhas = [...new Set([...itens, ...Object.values(DE_HOJE).flatMap(h => Object.values(h.eq))])].filter(i => i && !contaDe(i));
    // As lutas e a conta juntas, cada uma pelo que se pode confiar nela.
    const vale = c => { const e = Math.max(c.r.ep, 1e-3) ** -2, m = DUVIDA ** -2; return (c.r.g * e + c.m * m) / (e + m); };
    const antes = trocasDe(atual.st), tinha = pecasDe(atual.st).filter(contaDe).length; console.log(`  economia: ${antes} trocas para trazer ${[...vindas(atual.st)].map(([c, n]) => `${n} da conta ${c + 1}`).join(', ') || 'nada'} (${seg()})`);
    for (let volta = 1; volta <= 12 && trocasDe(atual.st) && comFolga(); volta++) {
      const st0 = atual.st, x0 = xDe(st0), base = equipe.prever(x0), usadas = pecasDe(st0), ops = [], iguais = new Set();
      for (const [c, n] of vindas(st0)) {
        const falta = n - pagas(c), k = (falta - 1) % 4 + 1, dela = usadas.filter(i => contaDe(i) === c); if (falta <= 0 || dela.length < k) continue;
        // Sai a que menos falta faz, uma por vez, com o resto repartido de novo.
        let pode = new Set([...minhas, ...usadas]), x = null; const sai = [];
        for (let t = 0; t < k; t++) { let melhor = null;
          for (const i of dela) if (pode.has(i)) { const sem = new Set(pode); sem.delete(i); const z = equipe.vestirSo(x0, sem), v = z ? equipe.prever(z) : -Infinity; if (z && (!melhor || v > melhor.v)) melhor = { i, sem, z, v }; }
          if (!melhor) { x = null; break; } pode = melhor.sem; x = melhor.z; sai.push(melhor.i); }
        if (!x) continue;
        // O mesmo, mexendo só nos espaços que ficaram vazios: o time que já provou que ganha muda o mínimo.
        const y = JSON.parse(JSON.stringify(x0)); for (const i of sai) { const s = I.get(i).s, p = y.time.find(q => y.eq[q][s] === i), livre = minhas.filter(j => I.get(j).s === s && !y.time.some(q => y.eq[q][s] === j)); const v = livre.map(j => { const z = JSON.parse(JSON.stringify(y)); z.eq[p][s] = j; return { z, v: equipe.prever(z) }; }).sort((a, b) => b.v - a.v)[0]; if (v) y.eq = v.z.eq; }
        for (const z of [x, y]) { const st = comEq(st0, z.eq), chave = JSON.stringify(setup(st)); if (iguais.has(chave) || trocasDe(st) >= trocasDe(st0)) continue; iguais.add(chave); ops.push(novo(st, `sem ${sai.map(nomeI).join(', ')}`, { m: equipe.prever(xDe(st)) - base })); }
      }
      if (!ops.length) break;
      const b = 8000009 + 1000003 * volta, prova = async (v, N) => { await Promise.all([atual, ...v].map(c => ate(c, N, b))); for (const c of v) c.r = ganho(c, atual, b); return v.sort((p, q) => vale(q) - vale(p)); };
      const top = (await prova(ops, [12, 96, 48])).filter(c => vale(c) > -2 * MINIMO).slice(0, 2); for (const c of ops) console.log(`    ${pct(vale(c))} (lutas ${pct(c.r.g)} ± ${(c.r.ep * 100).toFixed(1)}, conta ${pct(c.m)}) ${c.d}`);
      const [c] = top.length ? await prova(top, [40, 480, 240]) : []; if (!c || vale(c) <= -MINIMO) { if (c) console.log(`  economia: a próxima troca vale ${pct(-vale(c))}, fica (${seg()})`); break; }
      console.log(`  POUPA 1 troca: ${c.d} (${pct(vale(c))}; lutas ${pct(c.r.g)} ± ${(c.r.ep * 100).toFixed(1)}) (${seg()})`); atual = novo(c.st, 'com menos trocas');
    }
    if (trocasDe(atual.st) < antes) economia = { trocas: antes - trocasDe(atual.st), pecas: tinha - pecasDe(atual.st).filter(contaDe).length };
  }
  // O conjunto todo precisa ganhar do time de hoje com folga: trocas de 1% que se somavam por sorte faziam cada análise pedir
  // mudanças de novo (o dono, 22/12). Espaço vazio que ganhou peça sempre vale.
  if (!MERCADO && !TIMES && feitas.length) {
    const ref = novo(inicial(), 'hoje'), vazio = ref.st.party.some(p => SLOTS.some(s => !ref.st.heroes[p].eq[s] && (atual.st.heroes[p] || { eq: {} }).eq[s])), N = [20, 240, 96];
    await Promise.all([ate(ref, N, 7000003), ate(atual, N, 7000003)]); const r = ganho(atual, ref, 7000003);
    console.log(`  conjunto: ${pct(r.g)} ± ${(r.ep * 100).toFixed(1)}`);
    if (!vazio && r.g <= Math.max(0.02, 2 * r.ep)) { console.log('  ganho pequeno demais: fica o time de hoje'); economia = null; atual = ref; feitas.length = 0; paradas.length = 0; }
  }
  const ini = novo(inicial(), 'hoje'); await Promise.all([ate(ini, CONF, 77), ate(atual, CONF, 77)]);
  // Quem carrega o time no chefe: parte do dano e da cura (com escudo) de cada herói do time sugerido. Só explica, não escolhe.
  const carrega = (() => { const L = (atual.L[77] || {}).p || [], soma = new Map(); let D = 0, C = 0;
    for (const luta of L) for (const x of luta.her || []) { const o = soma.get(x.n) || { d: 0, c: 0 }; o.d += x.dmg + (x.dot || 0); o.c += x.heal + x.sh; soma.set(x.n, o); D += x.dmg + (x.dot || 0); C += x.heal + x.sh; }
    return [...soma].sort((a, b) => b[1].d - a[1].d).map(([n, o]) => `${n}: ${Math.round(100 * o.d / (D || 1))}% do dano` + (C > 0 ? `, ${Math.round(100 * o.c / C)}% da cura e escudo` : '')); })();
  const li = c => { const L = c.L[77]; return `farm ${xpm(L.f).toFixed(0)} XP/min · chefe ${PUSH}: ${(med(L.p.map(r => r.win)) * 100).toFixed(0)}% · chefe ${PUSH2}: ${(med(L.q.map(r => r.win)) * 100).toFixed(0)}%`; };
  console.log(`\nHOJE    ${li(ini)}\nDEPOIS  ${li(atual)}\n\nTROCAS${feitas.length ? '' : ': nenhuma, o time de hoje continua melhor'}`);
  // Os mesmos textos vão para a tela e para o arquivo que o MithHub mostra.
  const passos = [], compras = [], refino = [], fora2 = [], passo = (x, novo) => { if (novo && novo.anuncio) compras.push({ passo: passos.length, ...novo.anuncio }); passos.push(x); console.log('  - ' + x); };
  // Pelo time final, vaga a vaga: um herói que entrou e depois saiu não aparece.
  const duplaDe = p => atual.st.heroes[p].ab.map(k => AG[H.get(p).a].ab[k]).join(' + ');
  const deHoje = k => S.party[atual.st.vagas[k]]; // quem está hoje na vaga do herói k do time novo
  atual.st.party.forEach((p, k) => { const sai = deHoje(k); if (p !== sai) passo(`${nomeH(p)} ${H.get(sai) ? `no lugar de ${nomeH(sai)}` : 'na vaga vazia'}, com ${duplaDe(p)}`, H.get(p)); });
  for (const p of atual.st.party) if (orig[p] && orig[p].ab.join() !== atual.st.heroes[p].ab.join()) passo(`${AG[H.get(p).a].n}: habilidades ${duplaDe(p)}`);
  for (const p of atual.st.party) for (const s of SLOTS) { const sai = deHoje(atual.st.party.indexOf(p)), o = (orig[p] || orig[sai] || { eq: {} }).eq[s], c = atual.st.heroes[p].eq[s]; if (o !== c) passo(`${AG[H.get(p).a].n} · ${SLOTN[s]}: sai ${nomeI(o)}, entra ${nomeI(c)}`, I.get(c)); }
  for (const p of atual.st.party) for (const s of SLOTS) { const i = atual.st.heroes[p].eq[s]; if (atual.st.rf[i] && i !== (orig[p] || { eq: {} }).eq[s]) { refino.push({ id: i, heroi: AG[H.get(p).a].n, peca: `${SLOTN[s]}: ${nomeI(i)}`, de: I.get(i).rf || 0, ate: RF }); console.log(`  - refinar ${nomeI(i)} até +${RF}`); } }
  console.log('\nNÃO ENTRARAM (melhor uso medido; negativo = piora o time)');
  const usados = new Set(atual.st.party.flatMap(p => [p, ...Object.values(atual.st.heroes[p].eq)]));
  const medida = c => c.conf || c.r, limite = g => Math.max(-0.99, g);
  [...visto].filter(([k]) => !usados.has(+k.slice(3))).map(([, c]) => c).sort((a, b) => medida(b).g - medida(a).g).forEach(c => { const nm = c.hid ? nomeH(c.hid) : nomeI(c.iid), g = limite(medida(c).g); fora2.push(`${nm}: ${pct(g)}`); console.log(`  ${pct(g).padStart(7)} (${medida(c).n + medida(c).m} lutas de chefe) ${nm}`); });
  for (const [id, m] of fora) console.log(`  cópia mais fraca que ${nomeH(m)}: ${nomeH(id)}`);
  // Herói de raridade maior que a de quem ele substituiria: quem olha a lista quer saber por que ele ficou de fora.
  const explica = poucoGanho.filter(x => !atual.st.party.some(p => x.startsWith(`${nomeH(p)}:`))), vagaDe = h => atual.st.party.find(p => H.get(p).a === h.a);
  for (const id of herois) { const h = H.get(id), c = visto.get('hid' + id); if (atual.st.party.includes(id) || semTreino.has(id) || !c || explica.some(x => x.startsWith(`${nomeH(id)}:`))) continue;
    const sai = vagaDe(h) || +c.dupla.split('>')[1]; if (!H.get(sai) || h.r <= H.get(sai).r) continue; const g = limite(medida(c).g), n = Math.abs(g * 100).toFixed(0);
    explica.push(`${nomeH(id)}: ${g < 0 ? `rende ${n}% a menos que ${nomeH(sai)} no mesmo nível` : `empata com ${nomeH(sai)} no mesmo nível (+${n}%, dentro da margem de erro)`}`); }
  if (!MERCADO && SO !== 'itens' && opt('herois', 'novos') !== 'nada') for (const h of S.heroes) if (emExpedicao(h) && h.r > Math.min(...atual.st.party.map(p => H.get(p).r))) explica.push(`${nomeH(h.id)}: está em expedição e não entrou no teste`);
  for (const [id, m] of fora) { const p = vagaDe(H.get(id)); if (p && H.get(id).r > H.get(p).r) explica.push(`${nomeH(id)}: você tem outro igual mais forte, ${nomeH(m)}`); }
  const placar = c => { const L = c.L[77]; return { farm: Math.round(xpm(L.f)), chefe: med(L.p.map(r => r.win)), chefe2: med(L.q.map(r => r.win)) }; };
  // O teste iguala os níveis e conta o refino; aqui os dois times lutam com o nível e o refino que têm hoje.
  let agora = null;
  if (NIVEL_REAL.size && (refino.length || atual.st.party.some(p => NIVEL_REAL.get(p) < NIV))) {
    const real = st => { const z = clone(st); for (const p of z.party) z.heroes[p].lv = NIVEL_REAL.get(p) || 1; z.rf = {}; return novo(z, 'nível de hoje'); };
    const a = real(ini.st), b = real(atual.st); await Promise.all([ate(a, [8, 48, 16], 77), ate(b, [8, 48, 16], 77)]);
    agora = { hoje: placar(a), depois: placar(b), baixos: atual.st.party.filter(p => NIVEL_REAL.get(p) < NIV && !S.party.includes(p)).map(p => `${AG[H.get(p).a].n} (nível ${NIVEL_REAL.get(p)})`) };
    console.log(`\nNO NÍVEL DE HOJE  antes ${JSON.stringify(agora.hoje)}  depois ${JSON.stringify(agora.depois)}  ${agora.baixos.join(', ')}`);
  }
  // Cada herói que entrou contra quem saiu: quanto rende no mesmo nível e a partir de qual nível já ganha do de hoje.
  const duelos = [];
  if (!RAPIDO && comFolga()) for (const [k, p] of atual.st.party.entries()) { const sai = deHoje(k); if (p === sai || !H.get(sai) || atual.st.party.includes(sai)) continue;
    const semEle = clone(atual.st); semEle.party[k] = sai; semEle.heroes[sai] = { ...clone(atual.st.heroes[p]), ab: orig[sai].ab.slice() }; delete semEle.heroes[p];
    semEle.saiu = (semEle.saiu || []).filter(x => x !== sai).concat(p);
    const M = [6, 48, 20], velho = novo(semEle, 'quem saiu'), igual = novo(atual.st, 'quem entrou'); await Promise.all([ate(velho, M, 88), ate(igual, M, 88)]);
    const d = { idEntra: p, idSai: sai, entra: nomeH(p), sai: nomeH(sai), nivelEntra: HOJE_NIV.get(p) || 1, nivelSai: HOJE_NIV.get(sai) || 1, melhor: ganho(igual, velho, 88).g, aPartir: null };
    if (d.nivelEntra < d.nivelSai) {
      const com = (st, id, lv) => { const z = clone(st); for (const q of z.party) z.heroes[q].lv = Math.max(1, HOJE_NIV.get(q) || 1); z.heroes[id].lv = lv; return novo(z, 'nível ' + lv); };
      const passo = Math.max(1, Math.ceil((d.nivelSai - d.nivelEntra) / 5)), niveis = []; for (let n = d.nivelEntra; n < d.nivelSai; n += passo) niveis.push(n); niveis.push(d.nivelSai);
      const ref = com(semEle, sai, d.nivelSai), ops = niveis.map(n => com(atual.st, p, n)); await Promise.all([ref, ...ops].map(c => ate(c, [3, 24, 12], 99)));
      // O primeiro nível de onde em diante ele não perde mais: um acerto solto no meio é sorte.
      const g = ops.map(c => ganho(c, ref, 99).g); let i = g.length; while (i > 0 && g[i - 1] >= 0) i--; d.aPartir = i < g.length ? niveis[i] : null;
    }
    duelos.push(d); console.log(`  ${d.entra} x ${d.sai}: ${pct(d.melhor)} ${REAL ? 'no nível de cada um' : 'no mesmo nível'}; hoje nível ${d.nivelEntra} x ${d.nivelSai}; ganha a partir do ${d.aPartir ?? '-'} (${seg()})`);
  }
  const somaDe = cur => compras.filter(x => x.cur === cur).reduce((t, x) => t + x.price, 0), fmt = n => n.toLocaleString('pt-BR');
  const saldo = MERCADO ? `${S.dia === null ? `Não consegui ler os diamantes. Você tem ${fmt(SALDO.gold)} de ouro.` : `Você tem ${fmt(SALDO.dia)} diamantes e ${fmt(SALDO.gold)} de ouro.`} As compras sugeridas somam ${fmt(somaDe('dia'))} diamantes e ${fmt(somaDe('gold'))} de ouro.` : '';
  const mem = MEMORIA && !SEM_CACHE ? await memoriaTexto() : null;
  const texto = JSON.stringify({ saldo, caros, economia, carrega, duelos, agora, refino, explica, paradas, cortes: { testados: herois.length, pecas: itens.size, itens: fraco.i.length, herois: fraco.h.length, copias: fora.size }, hoje: placar(ini), depois: placar(atual), passos, compras, fora: fora2, save: ORIG, nivel: NIV, farm: FARM, push: PUSH, push2: PUSH2, trocas: feitas.map(f => f.d), vazias: S.party.filter(p => !p).length, estado: { ...atual.st, vagas: undefined, party: S.party.map((_, k) => atual.st.party[atual.st.vagas.indexOf(k)] || 0) }, ranking: [...visto.values()].map(c => ({ id: c.iid || c.hid, d: c.d, ...c.r })), ...(mem ? { memoria: mem } : {}) }, null, 1);
  fs.writeFileSync(opt('saida'), texto);
  console.log(`\n${lutas} lutas em ${seg()}`);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
