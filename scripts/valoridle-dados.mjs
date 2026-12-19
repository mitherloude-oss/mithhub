// Gera src/shared/valoridle-data.ts a partir do código público do jogo, lido pelo simulador.
// Uso (depois de `node baixar-build.js` em ValorIdle/ferramentas/sim): node scripts/valoridle-dados.mjs
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const { EXPR } = createRequire(import.meta.url)('../src/sim/dados.js');
const sim = path.join(os.homedir(), 'ValorIdle', 'ferramentas', 'sim');
const g = createRequire(import.meta.url)(path.join(sim, 'motor.js')).carregar(path.join(sim, '../../dados/saves/save-atual.json'));
const data = JSON.parse(
  g.ev(EXPR),
);
const out = `// Gerado por scripts/valoridle-dados.mjs. Não editar à mão.\n/* eslint-disable */\n\nexport interface ValorData {\n  /** Game version these names and texts came from. */\n  build: string;\n  rarities: string[];\n  /** Bonus of each refine level over the base stats. */\n  refine: number[];\n  difficulties: string[];\n  /** Recommended power (\`recPow\`) of each world boss: stages 9, 19, 29... */\n  bossPower: number[];\n  stats: Record<string, string>;\n  slots: Record<string, string>;\n  /** Same order as the hero numbers in the save. */\n  agents: Array<{ name: string; role: string; passive: string; abilities: Array<[name: string, cooldown: number, text: string]> }>;\n  sets: Record<string, { name: string; use: string; tiers: Array<[pieces: number, bonus: string]> }>;\n  /** Name in the save → name on the screen and set. */\n  items: Record<string, [name: string, set: string]>;\n  mods: Record<string, [name: string, percent: number, negative: number]>;\n  idols: Record<string, string>;\n  petNames: Record<string, string>;\n  petLines: Record<string, string[]>;\n}\n\nexport const VALOR_DATA: ValorData = ${JSON.stringify(data, null, 1)};\n`;
fs.writeFileSync('src/shared/valoridle-data.ts', out);
console.log(`Versão ${data.build}: ${data.agents.length} heróis, ${Object.keys(data.sets).length} conjuntos, ${Math.round(out.length / 1024)} KB`);
