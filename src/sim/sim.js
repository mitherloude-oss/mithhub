// Simulador de fases do VALOR IDLE usando o motor original (campSim + tpSnap, o mesmo caminho do servidor).
'use strict';
const M = require('./motor');

function abrir(savePath) {
  const g = M.carregar(savePath);
  g.ev(`globalThis.__base = JSON.stringify(S);
  globalThis.__reset = function(){ S = JSON.parse(__base); rebuildMaps(); };
  // aplica um setup: {party:[ids], heroes:{id:{ab:[i,j], eq:{slot:itemId|0}}}, pets:{chave:pet de teste}}
  globalThis.__aplica = function(st){
    __reset(); globalThis.__eq = st && st.equipe === 0 ? undefined : {xpGain:1,goldGain:1,petXp:1,petGold:1,petMs:1}; // EXP da equipe (acessório e pet) conta sempre desde 19/12
    if(!st) return;
    if(st.heroes) for(const id in st.heroes){
      const h = heroMap.get(+id), d = st.heroes[id];
      if(d.ab) h.ab = d.ab.slice();
      if(d.lv) h.lv = d.lv;
      if(d.eq) for(const s in d.eq){
        const nv = d.eq[s];
        const old = h.eq[s]; if(old){ const it = itemMap.get(old); if(it) it.eq = 0; delete h.eq[s]; }
        if(nv){ const it = itemMap.get(nv);
          if(it.eq && it.eq !== h.id){ const o = heroMap.get(it.eq); if(o){ for(const k in o.eq) if(o.eq[k]===nv) delete o.eq[k]; } }
          it.eq = h.id; h.eq[s] = nv; }
      }
      if(d.pt !== undefined) h.pt = d.pt;
    }
    if(st.pets){ S.pets = Object.assign({}, S.pets, st.pets); }
    if(st.party) S.party = st.party.slice();
    // só para medir: soma atributo ou efeito numa peça do herói {heroi:{atk:30}} (pesos.js)
    if(st.bonus) for(const id in st.bonus){ const h=heroMap.get(+id); for(const k in st.bonus[id]){ const m=/^(cdr|abilPow|buffDur)$/.test(k), it=itemMap.get(h.eq[m?'habilidade':'arma']); if(!it) continue; const c=m?'md':'st'; it[c]=Object.assign({},it[c]); it[c][k]=(it[c][k]||0)+st.bonus[id][k]; } }
    if(st.rf) for(const id in st.rf){ const it = itemMap.get(+id); if(it) it.rf = st.rf[id]; }
    if(st.x) for(const id in st.x){ const it = itemMap.get(+id); if(it) it.x = st.x[id]; } // linha extra do +6 (refino.js)
  };
  // Pet de medir (pets.js): um bônus só, no tamanho de um Supremo. O jogo recusa, porque um Supremo de verdade tem mais.
  if (__ev('typeof petBad')==='function') __ev('petBad=(function(o){return function(p){return p&&p.medir?null:o(p)}})(petBad)');
  // equipe: conta também EXP, ouro e movimento, que a foto do jogo deixa de fora (pets.js).
  // Vaga vazia do time (0 ou null) não luta, como no jogo.
  globalThis.__fotos = function(ids){ return (ids||S.party).filter(Boolean).map(id=>tpSnap(heroMap.get(id),1,__eq)); };
  globalThis.__luta = function(A, stage, seed){
    const r = campSim(A, seed, stage);
    return r;
  };
  // Só desenho (números de dano, faíscas e o relatório da tela): nada disso muda a luta e levava metade do tempo.
  for (const f of ['fmt','addFx','addNum','addDmgNum','repSave']) if (__ev('typeof '+f)==='function') __ev(f+'=function(){return ""}');
  globalThis.__lutaDet = function(A, stage, seed){
    // mesma coisa que campSim, mas devolve o relatório por herói
    const a=B; SIM_SILENT=true;
    try{
      const rng=mulberry32(seed>>>0||1);
      withRng(rng,()=>startBattle("campaign",{A:A,s:clamp(stage|0,0,CAL.N-1)}));
      B.rng=rng; let i=0;
      while(!B.result&&i++<CAMP_SIM_MAX)battleTick(STEP);
      if(!B.result)finishBattle(false);
      const rw=B.rw||{g:0,x:0,km:[0,0,0]};
      return {win:B.result==="win"?1:0,t:B.time,d:B.time+B.endT,x:rw.x,g:rw.g,km:rw.km,qi:B.qi,
        bf:(function(){if(B.result==="win")return 0;const b=B.enemies.find(e=>e.kind==="boss"&&!e.dead);return b?b.hp/b.maxHp:1})(),
        her:B.heroes.map(h=>({n:AGENTS[h.a].name,dmg:Math.round(h.rp.dmg),heal:Math.round(h.rp.heal),sh:Math.round(h.rp.shield),
          taken:Math.round(h.rp.taken),deaths:h.rp.deaths,dot:Math.round(h.rp.dot||0)}))};
    } finally { SIM_SILENT=false; B=a; }
  };`);
  return g;
}

// roda N sementes de uma fase para um setup e resume
function fase(g, setup, stage, n = 20, seed0 = 1) {
  g.ctx.__st = setup || null;
  g.ev('__aplica(__st)');
  const A = g.ev('__fotos()');
  g.ctx.__A = A;
  let win = 0, t = 0, tw = 0, x = 0, deaths = 0, nw = 0, bd = 0;
  const her = {};
  for (let k = 0; k < n; k++) {
    g.ctx.__sd = seed0 + k * 7919;
    const r = g.ev(`__lutaDet(__A, ${stage}, __sd)`);
    win += r.win; t += r.d; x += r.x; bd += 1 - (r.bf || 0);
    if (r.win) { tw += r.d; nw++; }
    for (const h of r.her) {
      const o = her[h.n] || (her[h.n] = { dmg: 0, heal: 0, sh: 0, taken: 0, deaths: 0, dot: 0 });
      for (const kk in o) o[kk] += h[kk];
      deaths += h.deaths;
    }
  }
  for (const k in her) for (const kk in her[k]) her[k][kk] /= n;
  return { stage, n, winRate: win / n, tMed: t / n, tVit: nw ? tw / nw : null, xpMin: x / t * 60, mortes: deaths / n, chefe: bd / n, her };
}

module.exports = { abrir, fase };

