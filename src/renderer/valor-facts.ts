import type { ValorChest, ValorIdleSummary } from '../shared/valoridle.js';
import { compactNumber } from './format.js';
import { L } from './messages.js';

const lang = (): string => document.documentElement.lang || 'pt-BR';
const num = (value: number): string => value.toLocaleString(lang());
const short = (value: number): string => (value >= 10_000 ? compactNumber(value, lang()) : num(Math.round(value)));
/** The game's day is Brasília's, the same rule as valorDay in shared/valoridle.ts. */
const gameDay = (): string => new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);

const CHESTS: ReadonlyArray<[ValorChest, () => string]> = [
  ['branco', () => L`Branco`],
  ['azul', () => L`Azul`],
  ['dourado', () => L`Dourado`],
  ['vermelho', () => L`Vermelho`],
];

/** "45 s", "3 min", "2 h 10 min". */
export function spanOf(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 90) return `${seconds} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} h${rest > 0 ? ` ${rest} min` : ''}`;
}

/** Chests waiting to be opened: "2 Branco · 1 Dourado". */
export function chestsWaiting(save: ValorIdleSummary): string {
  const list = CHESTS.filter(([id]) => save.chests[id] > 0).map(([id, name]) => `${num(save.chests[id])} ${name()}`);
  if (save.dungeonChests > 0) list.push(L`${num(save.dungeonChests)} de masmorra`);
  return list.join(' · ') || L`Nenhum`;
}

/** The two chests that come just by playing; the others depend on beating bosses. */
export function nextChests(save: ValorIdleSummary): string {
  const now = Date.now();
  return CHESTS.slice(0, 2)
    .map(([id, name]) => `${name()} ${save.chestReadyAt[id] > now ? spanOf(save.chestReadyAt[id] - now) : L`já pode cair`}`)
    .join(' · ');
}

export function bestStage(save: ValorIdleSummary): string {
  const best = save.chestStage;
  if (best) return L`Fase ${best.stage} · ${short(best.xpPerMinute)}/min`;
  return save.stages.length > 0 ? L`nenhum chefe com baú medido` : L`ainda medindo`;
}

export const stageTime = (save: ValorIdleSummary): string => (save.secondsPerStage === null ? L`ainda medindo` : `${Math.round(save.secondsPerStage)} s`);

export function dungeonsToday({ dungeons }: ValorIdleSummary): number {
  return dungeons.day === gameDay() ? Math.min(dungeons.done, 2) : 0;
}

/** Fights left today; a new day gives all of them back. */
export const arenaLeft = ({ daily }: ValorIdleSummary): number => (daily.day === gameDay() ? daily.arena : 5);
export const guildBossLeft = ({ daily }: ValorIdleSummary): number | null => (daily.guildBoss === null ? null : daily.day === gameDay() ? daily.guildBoss : 3);
export const playedToday = ({ played }: ValorIdleSummary): string => spanOf((played[gameDay()] ?? 0) * 1000);

/** Dungeons open in this stage. */
const DUNGEON_STAGE = 60;

/** What the day still offers and the chests nobody opened; empty when there is nothing. */
export function todoToday(save: ValorIdleSummary): string {
  const dungeons = save.frontier >= DUNGEON_STAGE ? 2 - dungeonsToday(save) : 0;
  // An account that never fought there has no day noted: it may not be open yet.
  const arena = save.daily.day === '' ? 0 : arenaLeft(save);
  const guild = guildBossLeft(save) ?? 0;
  const chests = save.dungeonChests + Object.values(save.chests).reduce((sum, n) => sum + n, 0);
  return [
    dungeons === 1 ? L`1 masmorra` : dungeons > 1 ? L`${dungeons} masmorras` : '',
    arena === 1 ? L`1 luta de arena` : arena > 1 ? L`${arena} lutas de arena` : '',
    guild === 1 ? L`1 luta no chefe da guild` : guild > 1 ? L`${guild} lutas no chefe da guild` : '',
    chests === 1 ? L`1 baú para abrir` : chests > 1 ? L`${num(chests)} baús para abrir` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

/** The numbers worth a look in the home screen, most useful first. */
export function homeFacts(save: ValorIdleSummary): Array<[string, string]> {
  const guild = guildBossLeft(save);
  return [
    [L`Fase`, save.stage === save.frontier ? L`${save.stage} (fronteira)` : L`${save.stage} de ${save.frontier}`],
    [L`Melhor fase para XP`, bestStage(save)],
    [L`Tempo por fase`, stageTime(save)],
    [L`Baús para abrir`, chestsWaiting(save)],
    [L`Próximos baús`, nextChests(save)],
    [L`Masmorras hoje`, L`${dungeonsToday(save)} de 2`],
    [L`Lutas de arena`, L`sobram ${arenaLeft(save)}`],
    ...(guild === null ? [] : ([[L`Chefe da guild`, L`sobram ${guild}`]] as Array<[string, string]>)),
    [L`Nível do time`, num(save.partyLevel)],
    [L`Mochila`, `${num(save.items)}/${num(save.itemCap)}`],
    [L`Ouro`, `${short(save.gold)} · ${short(save.goldPerMinute)}/min`],
    [L`Fragmentos`, short(save.fragments)],
  ];
}
