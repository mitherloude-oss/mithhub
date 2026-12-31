import * as fs from 'node:fs';
import * as path from 'node:path';
import { Worker } from 'node:worker_threads';

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/**
 * A made-up game with the few names the simulator uses, so that its files run whole in the tests, without
 * the real code of the game. A fight is one sum: what the heroes, pieces, refine and pets are worth
 * against what the stage asks, with a little luck from the seed. As in the real one, a hero that does
 * not exist breaks it, and an empty place does not.
 */
const GAME = `
const AGENTS = Array.from({ length: 9 }, (_, i) => ({ id: 'h' + i, name: 'Heroi' + i, role: i === 1 || i === 8 ? 'dps' : 'tank', abil: [0, 1, 2].map((k) => ({ n: 'hab' + k })) }));
const ITEM_NAMES = { arma: ['espada'], mouse: ['couraca'] }, inm = (n) => n;
const SLOT_NAME = { arma: 'Arma', mouse: 'Peitoral' }, STAT_NAME = { atk: 'Ataque' }, ABIL_MODS = {}, IDOLS = {}, RF = { BON: [0, .03, .06, .09, .13, .17, .22, .28, .36, .45] };
const PET = { SC: [1, 2, 3, 4, 5, 6, 7], TEAM: { gold: 1 } }, CAL = { N: 2000 }, STEP = 1, CAMP_SIM_MAX = 5, BOSS_WORTHY = 9;
let S = null, B = null, SIM_SILENT = false, heroMap = new Map(), itemMap = new Map();
function rebuildMaps() { heroMap = new Map(S.heroes.map((h) => [h.id, h])); itemMap = new Map(S.items.map((i) => [i.id, i])); }
function applyLoaded(save) { S = save; rebuildMaps(); S.party = [0, 1, 2, 3, 4].map((k) => (heroMap.has(S.party[k]) ? S.party[k] : null)); }
function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
function mulberry32(a) { return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function withRng(rng, run) { run(); }
function worth(h) {
  const gear = Object.values(h.eq).filter(Boolean).reduce((sum, id) => { const i = itemMap.get(id); return sum + i.st.atk * (1 + RF.BON[i.rf || 0]) * (1 + h.r / 10); }, 0);
  const pet = S.pets && S.pets[h.pt];
  return (h.r * 100 + h.b[0] + h.ab[0] * 3 + gear + (pet && pet.ln.includes('dano') ? pet.r * 10 : 0)) * (0.5 + h.lv / 200);
}
function tpSnap(h) { return { a: h.a, p: worth(h) }; }
function partyPower() { return S.party.map((id) => heroMap.get(id)).filter(Boolean).reduce((sum, h) => sum + worth(h), 0); }
function recPow(s) { return 1000 + s * 10; }
function xpFrontMul() { return 1; }
const XFER = { xp20: .2, xp30: .3, xp50: .5 }, XFER_GOLD = { xp20: { p: 400, day: 3 }, xp30: { p: 800, day: 2 } };
function heroTotXp(h) { return Math.max(h.txp || 0, (h.lv - 1) * 1e5 + (h.xp || 0)); }
function addHeroXp(h, x) { h.txp = heroTotXp(h) + x; h.lv = 1 + Math.floor(h.txp / 1e5); h.xp = h.txp % 1e5; }
function campSim() {}
function startBattle(mode, { A, s }) { B = { A, s, time: 0, endT: 1, result: '', rw: null, enemies: [], heroes: A.map((h) => ({ a: h.a, rp: { dmg: h.p, heal: 0, shield: 0, taken: 0, deaths: 0 } })) }; }
function battleTick() {
  const force = B.A.reduce((sum, h) => sum + h.p, 0) * (0.9 + 0.2 * B.rng()), need = recPow(B.s);
  Object.assign(B, { time: 20 * need / force, result: force > need ? 'win' : 'lose', rw: { g: 0, x: force > need ? 100 + B.s : 0, km: [0, 0, 0] } });
  if (force <= need) B.enemies = [{ kind: 'boss', hp: need - force, maxHp: need }];
}
function finishBattle() {}
`;

/** Makes a Node worker look like the worker of a page, which is what boot.js expects. */
const SHELL = `
const { parentPort, workerData, Worker: Real } = require('node:worker_threads');
globalThis.self = globalThis;
const send = parentPort.postMessage.bind(parentPort);
self.postMessage = send;
parentPort.on('message', (data) => self.onmessage({ data }));
self.Blob = class { constructor(parts) { this.text = parts.join(''); } };
URL.createObjectURL = (blob) => blob.text;
self.Worker = class {
  constructor(boot) { this.real = new Real(workerData.shell, { eval: true, workerData: { shell: workerData.shell, boot } }); this.real.on('message', (data) => this.onmessage({ data })); this.real.on('error', (error) => this.onerror({ message: String(error) })); }
  postMessage(data) { this.real.postMessage(data); }
};
(0, eval)(workerData.boot);
`;

/** Runs one tool of src/sim to its end, as the app does, and gives back its answer. */
export function runSim(entry: 'triagem.js' | 'pets.js' | 'fases.js' | 'carregador.js' | 'ciclo.js', args: string[], files: Record<string, string>): Promise<Raw> {
  const folder = path.join(__dirname, '..', 'sim');
  const sources = Object.fromEntries(fs.readdirSync(folder).map((name) => [name, fs.readFileSync(path.join(folder, name), 'utf8')]));
  return new Promise((resolve, reject) => {
    const worker = new Worker(SHELL, { eval: true, workerData: { shell: SHELL, boot: sources['boot.js'] } });
    let problem = '';
    worker.on('error', reject);
    worker.on('message', (data: Raw) => {
      if (data.problem) problem = data.problem;
      if (!('exit' in data)) return;
      void worker.terminate();
      if (data.exit === 0) resolve(JSON.parse(data.output));
      else reject(new Error(problem || 'stopped'));
    });
    worker.postMessage({ entry, args: ['save', ...args, '--saida', 'output'], files, sources, cores: 2, game: { build: 'fake', arquivos: [GAME] } });
  });
}

export const simHero = (id: number, a: number, r: number, extra: Raw = {}): Raw => ({ id, a, r, b: [50, 50, 50, 50, 50, 50], lv: 100, ab: [0, 1], eq: {}, pt: '', ...extra });
export const simItem = (id: number, s: string, r: number, atk: number, extra: Raw = {}): Raw => ({ id, s, nm: s === 'arma' ? 'espada' : 'couraca', r, st: { atk }, eq: 0, ...extra });

/** Five heroes with a weapon each, and in the bag what `extra` puts there. */
export function simSave(extra: { heroes?: Raw[]; items?: Raw[] } = {}, change: Raw = {}): Raw {
  const team = [1, 2, 3, 4, 5];
  return {
    party: [...team],
    heroes: [...team.map((id) => simHero(id, id, 4, { eq: { arma: 10 + id } })), ...(extra.heroes ?? [])],
    items: [...team.map((id) => simItem(10 + id, 'arma', 4, 60, { eq: id, rf: 3 })), ...(extra.items ?? [])],
    pets: { p: { sp: 'lume', r: 2, ln: ['dano'] } },
    prog: { cur: 150, max: 160 },
    gold: 1000,
    dia: 0,
    ...change,
  };
}
