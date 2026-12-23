'use strict';
// Melhor fase para XP: luta cada fase perto da fronteira com o time de hoje. As de chefe dizem até onde o baú continua caindo.
const { Worker } = require('worker_threads'); const os = require('os'), fs = require('fs'), path = require('path');
const { abrir } = require('./sim');
const args = process.argv.slice(2), SAVE = path.resolve(args[0]), i0 = args.indexOf('--saida'), FARM = args.includes('--farm'), T0 = Date.now();
const S = JSON.parse(fs.readFileSync(SAVE, 'utf8')), g = abrir(SAVE), mx = S.prog.max;
const NW = Math.max(1, Math.min(8, Math.floor(os.cpus().length / 2))), livres = [], fila = [], pend = new Map(); let seq = 0;
for (let i = 0; i < NW; i++) { const w = new Worker(path.join(__dirname, 'trab.js'), { workerData: { save: SAVE } }); livres.push(w);
  w.on('message', m => { const p = pend.get(m.id); pend.delete(m.id); livres.push(w); m.err ? p.no(new Error(m.err)) : p.ok(m.out); andar(); }); w.on('error', e => { console.error(e); process.exit(1); }); }
function andar() { while (livres.length && fila.length) livres.pop().postMessage(fila.shift()); }
const lutar = (stage, de, ate) => { const ps = []; for (let i = de; i < ate; i += 4) { const seeds = []; for (let k = i; k < Math.min(ate, i + 4); k++) seeds.push(71 + k * 7919);
  ps.push(new Promise((ok, no) => { const id = ++seq; pend.set(id, { ok, no }); fila.push({ id, setup: null, stage, seeds }); })); } andar(); return Promise.all(ps).then(x => x.flat()); };
(async () => {
  const R = new Map(), soma = (v, f) => v.reduce((a, r) => a + f(r), 0);
  const roda = async (fs_, n) => { await Promise.all(fs_.map(async s => { const r = R.get(s) || []; r.push(...await lutar(s, r.length, n)); R.set(s, r); })); };
  // A derrota custa o tempo da luta inteira, por isso o XP vale só o que veio de vitória.
  const nota = s => { const v = R.get(s); return soma(v, r => (r.win ? r.x : 0)) / soma(v, r => r.d) * 60 * g.ev(`xpFrontMul(${s},${mx})`); };
  // O baú do chefe só cai com o Poder da equipe até BOSS_WORTHY vezes o recomendado da fase.
  const chefe = s => s % 10 === 9, teto = s => g.ev(`BOSS_WORTHY*recPow(${s})`), time = S.party.map(id => S.heroes.find(h => h.id === id)).filter(Boolean);
  const poderCom = k => { g.ctx.__st = { heroes: Object.fromEntries(time.map(h => [h.id, { lv: h.lv + k }])) }; return g.ev('__aplica(__st);partyPower()'); };
  const poder = poderCom(0), maior = Math.max(...time.map(h => h.lv));
  // Nível do herói mais forte até onde o baú ainda cai, com o time todo subindo junto.
  const nivelAte = s => { let a = 0, b = 300; while (a < b) { const m = Math.ceil((a + b) / 2); if (poderCom(m) <= teto(s)) a = m; else b = m - 1; } return maior + a; };
  // Só fase de chefe (a 10ª de cada mundo) que ainda dá baú: é onde o dono quer farmar. A fronteira entra para dizer se está travado.
  const alvo = []; for (let s = Math.max(9, mx - 110); s <= mx; s++) if (chefe(s) && poder <= teto(s)) alvo.push(s);
  await roda([...new Set([...alvo, ...(chefe(mx) ? [mx] : []), S.prog.cur])], 6);
  const ordem = [...alvo].sort((a, b) => nota(b) - nota(a)), top = ordem.slice(0, 6), cur = S.prog.cur;
  // --farm (a simulação automática): o farm não lê a linha do chefe da fronteira que só perde, então ele fica fora da 2ª rodada.
  // Fica quando o farm pode ler a linha: está no top 6, é a fase atual, já foi vencido no save (fim do mapa) ou a fase atual não tem linha.
  const semMx = FARM && !top.includes(mx) && mx !== cur && alvo.includes(cur) && !(Number(S.rend?.[mx]?.w) > 0);
  await roda([...new Set([...top, ...(chefe(mx) && !semMx ? [mx] : []), ...(FARM && !alvo.includes(cur) && cur !== mx ? [] : [cur])])], 24);
  const linha = s => { const v = R.get(s); return { fase: s, xp: Math.round(nota(s)), vit: soma(v, r => r.win) / v.length, seg: Math.round(soma(v, r => r.d) / v.length), ...(chefe(s) ? { teto: Math.round(teto(s)), nivel: poder <= teto(s) ? nivelAte(s) : null } : {}) }; };
  const out = { atual: linha(S.prog.cur), fases: [...new Set([...alvo, ...(chefe(mx) ? [mx] : [])])].filter(s => R.get(s).length >= 24).map(linha).sort((a, b) => b.xp - a.xp), fronteira: mx, poder: Math.round(poder) };
  if (i0 >= 0) fs.writeFileSync(args[i0 + 1], JSON.stringify(out));
  console.log(JSON.stringify(out), ((Date.now() - T0) / 1000).toFixed(0) + 's'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
