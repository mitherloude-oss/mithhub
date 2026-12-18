// Gera src/shared/valoridle-data.ts a partir do código público do jogo, lido pelo simulador do João.
// Uso (só no PC do João, depois de `node baixar-build.js` em ValorIdle/ferramentas/sim): node scripts/valoridle-dados.mjs
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const sim = path.join(os.homedir(), 'ValorIdle', 'ferramentas', 'sim');
const g = createRequire(import.meta.url)(path.join(sim, 'motor.js')).carregar(path.join(sim, '../../dados/saves/save-atual.json'));
const data = JSON.parse(
  g.ev(`(() => {
    const limpa = (t) => String(t).replace(/<[^>]+>/g, '').replace(/\\s+/g, ' ').trim();
    const heroi = (a) => ({ a, r: 4, b: [90, 90, 90, 90, 90, 90], lv: 100, eq: {}, ab: [0, 1] }), refer = (a) => heroCalc(heroi(a));
    return JSON.stringify({
      build: SITE_BUILD,
      rarities: RAR.map((r) => r.name),
      refine: RF.BON,
      difficulties: DIFFS.map((d) => d.name),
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
  })()`),
);
const out = `// Gerado por scripts/valoridle-dados.mjs. Não editar à mão.\n/* eslint-disable */\n\nexport interface ValorData {\n  /** Game version these names and texts came from. */\n  build: string;\n  rarities: string[];\n  /** Bonus of each refine level over the base stats. */\n  refine: number[];\n  difficulties: string[];\n  stats: Record<string, string>;\n  slots: Record<string, string>;\n  /** Same order as the hero numbers in the save. */\n  agents: Array<{ name: string; role: string; passive: string; abilities: Array<[name: string, cooldown: number, text: string]> }>;\n  sets: Record<string, { name: string; use: string; tiers: Array<[pieces: number, bonus: string]> }>;\n  /** Name in the save → name on the screen and set. */\n  items: Record<string, [name: string, set: string]>;\n  mods: Record<string, [name: string, percent: number, negative: number]>;\n  idols: Record<string, string>;\n  petNames: Record<string, string>;\n  petLines: Record<string, string[]>;\n}\n\nexport const VALOR_DATA: ValorData = ${JSON.stringify(data, null, 1)};\n`;
fs.writeFileSync('src/shared/valoridle-data.ts', out);
console.log(`Versão ${data.build}: ${data.agents.length} heróis, ${Object.keys(data.sets).length} conjuntos, ${Math.round(out.length / 1024)} KB`);
