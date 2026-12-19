'use strict';
// Nomes, habilidades, conjuntos e itens do jogo, lidos do código dele. Serve ao script scripts/valoridle-dados.mjs
// e ao app, que refaz a lista quando o jogo muda de versão.
const EXPR = `(() => {
    const limpa = (t) => String(t).replace(/<[^>]+>/g, '').replace(/\\s+/g, ' ').trim();
    const heroi = (a) => ({ a, r: 4, b: [90, 90, 90, 90, 90, 90], lv: 100, eq: {}, ab: [0, 1] }), refer = (a) => heroCalc(heroi(a));
    return JSON.stringify({
      build: SITE_BUILD,
      rarities: RAR.map((r) => r.name),
      refine: RF.BON,
      difficulties: DIFFS.map((d) => d.name),
      bossPower: Array.from({ length: Math.floor(INV.OPEN / 10) }, (_, i) => Math.round(recPow(i * 10 + 9))),
      stats: STAT_NAME,
      slots: SLOT_NAME,
      agents: AGENTS.map((a, i) => ({
        name: a.name,
        role: ROLES[a.role].name,
        passive: a.passive ? a.passive.n + ': ' + limpa(passiveDescFor(a.passive, heroi(i))) : '',
        abilities: a.abil.map((x) => [x.n, x.cd, limpa(abilDesc(x, refer(i)))]),
      })),
      sets: Object.fromEntries(Object.entries(SETS).map(([k, s]) => [k, { name: s.n, use: s.papel, tiers: Object.keys(s.t).map((n) => [+n, setLines(k, +n, 1).join('; ')]) }])),
      items: Object.fromEntries(Object.values(ITEM_NAMES).flat().map((n) => [n, [inm(n), ITEM_FAM[n] || '']])),
      mods: Object.fromEntries(Object.entries(ABIL_MODS).map(([k, m]) => [k, [m.name, m.pct ? 1 : 0, m.neg ? 1 : 0]])),
      idols: Object.fromEntries(Object.entries(IDOLS).map(([k, v]) => [k, v.d])),
      petNames: PET_NAMES,
      petLines: Object.fromEntries(Object.keys(PET_LINE_TXT).map((k) => [k, RAR.map((_, r) => ptLineTxt(k, r))])),
    });
  })()`;
module.exports = { EXPR };
if (process.argv.includes('--saida')) {
  require('fs').writeFileSync('output', require('./motor').carregar('save').ev(EXPR));
  process.exit(0);
}
