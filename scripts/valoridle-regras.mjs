// Gera src/shared/valoridle-rules-data.ts: números das regras de refino, transferência, fusão e fases do jogo.
// Uso (depois de `node baixar-build.js` em ValorIdle/ferramentas/sim): node scripts/valoridle-regras.mjs [save.json]
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const sim = path.join(os.homedir(), 'ValorIdle', 'ferramentas', 'sim');
const save = process.argv[2] ?? path.join(sim, '../../dados/saves/save-atual.json');
const g = createRequire(import.meta.url)(path.join(sim, 'motor.js')).carregar(path.resolve(save));
const data = JSON.parse(
  g.ev(`JSON.stringify({
    build: SITE_BUILD,
    refine: { max: RF.MAX, fragments: RF.FRAG, gold: RF.GOLD, rarityGold: RF.GOLDR, chance: RF.P, pity: RF.PITY },
    fuse: { size: FUSE.N, chance: FUSE.P, pity: FUSE.PITY },
    transfer: XFER,
    exclusiveItems: Object.keys(ITEM_FAM).filter((k) => isExclSet({ nm: k })),
    xpRarity: RAR.map((r) => r.xp),
    xpLevels: Array.from({ length: CAL.lmax - 1 }, (_, i) => Math.round(xpForLevel(i + 1) * 1e4) / 1e4),
    xpLast: CAL.lastDiff,
    bossPower: Array.from({ length: INV.OPEN / 10 }, (_, i) => Math.round(recPow(i * 10 + 9))),
  })`),
);
const type = `export interface ValorRules {
  /** Game version these numbers came from. */
  build: string;
  /** Forge: cost and chance of going from level i to i + 1. */
  refine: { max: number; fragments: number[]; gold: number[]; rarityGold: number[]; chance: number[]; pity: number };
  /** Combine: how many go in, chance of going up and the sure one after so many misses, by rarity. */
  fuse: { size: number; chance: number[]; pity: number[] };
  /** Share of the donor's experience each consumable passes on. */
  transfer: Record<string, number>;
  /** Items of special sets: the game does not combine them. */
  exclusiveItems: string[];
  xpRarity: number[];
  /** Experience from level i + 1 to i + 2, before the rarity. */
  xpLevels: number[];
  xpLast: number;
  /** Recommended Power of stage 10 of every world: stage number i * 10 + 9. */
  bossPower: number[];
}`;
const body = Object.entries(data).map(([key, value]) => `  ${key}: ${JSON.stringify(value)},`).join('\n');
fs.writeFileSync('src/shared/valoridle-rules-data.ts', `// Gerado por scripts/valoridle-regras.mjs. Não editar à mão.\n/* eslint-disable */\n\n${type}\n\nexport const VALOR_RULES: ValorRules = {\n${body}\n};\n`);
console.log(`Versão ${data.build}: ${data.xpLevels.length} níveis, ${data.bossPower.length} chefes`);
