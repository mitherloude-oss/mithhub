'use strict';
// Converte os anúncios lidos da tela do Mercado pelo MithHub em itens e heróis no formato do save.
// Linha: {id, kind:'hero'|'item', name, r, info, lines[], bars[], price, cur:'dia'|'gold', mode:'compra'|'leilao', mine}
const ID0 = 900000;
function converter(g, rows) {
  const T = g.ev(`({ag:AGENTS.map(a=>a.name),slot:SLOT_NAME,stat:STAT_NAME,bon:RF.BON,
    mods:Object.fromEntries(Object.entries(ABIL_MODS).map(([k,m])=>[m.name,{k,pct:m.pct}])),
    idl:Object.fromEntries(Object.entries(IDOLS).map(([k,v])=>[k,v.d])),
    nomes:Object.fromEntries(Object.entries(ITEM_NAMES).flatMap(([s,l])=>l.map(n=>[s+'|'+inm(n),n])))})`);
  const inv = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [v, k]));
  const SL = inv(T.slot), ST = inv(T.stat), num = s => parseFloat(String(s).replace(/\./g, '').replace(',', '.'));
  const IDL = Object.entries(T.idl).map(([k, d]) => [k, new RegExp('^' + d.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace('\\{v\\}', '([\\d.,]+)%') + '$')]);
  const itens = [], herois = [], falhas = [];
  rows.forEach((x, k) => {
    if (x.mine || !(x.price > 0)) return;
    const mk = `${x.mode === 'leilao' ? 'leilão, lance de' : 'compra por'} ${x.price.toLocaleString('pt-BR')} ${x.cur === 'dia' ? 'diamantes' : 'de ouro'}`, base = { id: ID0 + k, r: x.r, lk: false, nw: true, mk, c: { o: 'mk' + k },
      anuncio: { id: x.id, kind: x.kind, name: x.name, r: x.r, price: x.price, cur: x.cur, mode: x.mode } };
    if (x.kind === 'hero') {
      const a = T.ag.indexOf(x.name), lv = +(/Nv (\d+)/.exec(x.info) || [0, 1])[1];
      if (a < 0 || x.bars.length !== 6) return falhas.push(x.name);
      herois.push({ ...base, a, b: x.bars, lv, xp: 0, txp: 0, ab: [0, 1], eq: {} });
    } else if (x.kind === 'item') {
      const s = SL[x.info], rf = +(/ \+(\d)$/.exec(x.name) || [0, 0])[1], nm = T.nomes[s + '|' + x.name.replace(/ \+\d$/, '')];
      if (!s || !nm) return falhas.push(x.name);
      const it = { ...base, s, nm, eq: 0, rf, pn: 0 }, b = 1 + T.bon[rf], b2 = 1 + T.bon[rf] / 2; let ok = true;
      for (const l of x.lines) { let m;
        if (/^(★|Único|Conjunto)/.test(l)) continue;
        if ((m = /^\+([\d.]+) (.+)$/.exec(l)) && ST[m[2]]) (it.st = it.st || {})[ST[m[2]]] = Math.round(num(m[1]) / b);
        else if ((m = /^[+-]([\d.,]+)(%?) (.+)$/.exec(l)) && T.mods[m[3]]) (it.md = it.md || {})[T.mods[m[3]].k] = m[2] ? num(m[1]) / 100 / b2 : num(m[1]);
        else { const i = IDL.find(([, re]) => re.test(l)); if (i) (it.idl = it.idl || []).push({ k: i[0], v: num(i[1].exec(l)[1]) / 100 / b2 }); else ok = false; } }
      if (!ok || !(it.st || it.md || it.idl)) return falhas.push(x.name + ': ' + x.lines.join(' / '));
      itens.push(it);
    }
  });
  return { itens, herois, falhas };
}
module.exports = { converter, ID0 };
