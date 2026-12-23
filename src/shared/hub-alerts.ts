import { L } from './messages';
import type { PokeIdleProfileSummary } from './pokeidle';
import { chestStillDrops, isValorBoss } from './valor-stages';
import type { ValorIdleSummary } from './valoridle';

export interface HubAlert {
  /** Same key while the same problem lasts, so it warns once. */
  key: string;
  gameId: string;
  profileId: string;
  message: string;
}

export interface HubAlertInput {
  pokeidle: Record<string, PokeIdleProfileSummary>;
  valoridle: Record<string, ValorIdleSummary>;
  /** Simulated chance against the boss of the frontier, for the accounts already analyzed. */
  valorBoss?: Record<string, { stage: number; wins: number } | null>;
  /** PokeIdle accounts whose Auto XP the hub turned off after the game refused the move 3 times. */
  autoHuntStopped?: string[];
  /** PokeIdle accounts a map move left in the city for over 10 minutes. */
  stranded?: string[];
  /** The same, after the hub stopped trying. */
  abandoned?: string[];
  /** PokeIdle accounts that keep losing the whole team in the same hunt. */
  keepFalling?: string[];
  /** PokeIdle accounts whose page passed HEAVY_PAGE_MB (only told with the automatic reload off). */
  heavy?: string[];
  /** The same for ValorIdle. */
  valorHeavy?: string[];
  /** PokeIdle accounts seen hunting since the hub opened: only those can have left a hunt. */
  huntedSinceStart?: string[];
}

/** Supplies about to run out: under 2 hours left, still above zero (zero has its own alert). */
const LOW_SUPPLY_HOURS = 2;
/**
 * A fresh PokeIdle page takes about 300 MB, and one open for five hours was measured at 4 GB; a fresh
 * ValorIdle page takes 400-700 MB, and three reached 4-7 GB in one night.
 */
export const HEAVY_PAGE_MB = 2_048;
const LEFT_HUNT_MS = 10 * 60_000;

const BAG_ALMOST_FULL = 0.95;
/** About 7 in 10 prizes of a chest are items; the others are heroes. */
const ITEMS_PER_CHEST = 0.7;
const MANY_CHESTS = 10;
const VIP_WARNING_MS = 24 * 3_600_000;
const SAVE_STUCK_MS = 15 * 60_000;

/** Everything that needs the player right now. */
export function currentHubAlerts(input: HubAlertInput, now: number): HubAlert[] {
  const alerts: HubAlert[] = [];
  for (const [profileId, account] of Object.entries(input.pokeidle)) {
    const add = (kind: string, message: string): void => {
      alerts.push({ key: `pokeidle:${profileId}:${kind}`, gameId: 'pokeidle', profileId, message });
    };
    if (account.humanCheck) add('human', L`O jogo pediu a verificação de humano. Abra a conta e responda.`);
    if (input.stranded?.includes(profileId)) add('stranded', L`A conta está na cidade. O hub tenta voltar para a caça sozinho a cada 5 min.`);
    if (input.abandoned?.includes(profileId)) add('abandoned', L`A conta ficou na cidade e o hub parou de tentar voltar. Abra a conta e escolha o mapa.`);
    if (input.keepFalling?.includes(profileId)) add('falls', L`A equipe caiu 4 vezes em 2 horas e o hub parou de voltar. Escolha um mapa mais fraco.`);
    if (account.signedOut) add('signed-out', L`A conta saiu do login. Abra e entre de novo.`);
    if (account.sessionTaken) add('session-taken', L`A conta foi aberta em outro lugar e parou aqui.`);
    else if (account.status === 'stopped' && !account.signedOut) add('stopped', L`A caça parou.`);
    for (const kind of ['ball', 'potion', 'revive'] as const) {
      const chosen = account.supplies.filter((supply) => supply.kind === kind && supply.selected);
      if (chosen.length === 0 || chosen.some((supply) => supply.count > 0)) continue;
      if (kind === 'ball') add(kind, L`Acabaram as bolas selecionadas.`);
      else if (kind === 'potion') add(kind, L`Acabaram as poções selecionadas.`);
      else add(kind, L`Acabaram os revives selecionados.`);
    }
    for (const kind of ['ball', 'potion', 'revive'] as const) {
      const left = account.supplyUse?.[kind]?.hoursLeft;
      if (left === null || left === undefined || left <= 0 || left > LOW_SUPPLY_HOURS) continue;
      if (kind === 'ball') add('low-ball', L`As bolas acabam em menos de 2 horas.`);
      else if (kind === 'potion') add('low-potion', L`As poções acabam em menos de 2 horas.`);
      else add('low-revive', L`Os revives acabam em menos de 2 horas.`);
    }
    if (
      account.status === 'city' &&
      !input.stranded?.includes(profileId) &&
      !input.abandoned?.includes(profileId) &&
      !input.keepFalling?.includes(profileId) &&
      input.huntedSinceStart?.includes(profileId) &&
      account.lastActivityAt !== null &&
      now - account.lastActivityAt >= LEFT_HUNT_MS
    ) {
      add('left-hunt', L`Saiu da caça há mais de 10 min e está na cidade.`);
    }
  }
  for (const profileId of input.autoHuntStopped ?? []) {
    alerts.push({
      key: `pokeidle:${profileId}:auto-xp-off`,
      gameId: 'pokeidle',
      profileId,
      message: L`O Auto XP foi desligado: o jogo não aceitou a troca de mapa 3 vezes.`,
    });
  }
  for (const [gameId, heavy] of [['pokeidle', input.heavy], ['valoridle', input.valorHeavy]] as const) {
    for (const profileId of heavy ?? []) {
      alerts.push({ key: `${gameId}:${profileId}:memory`, gameId, profileId, message: L`A página passou de 2 GB de memória e deixa o PC lento. Recarregue a conta para liberar.` });
    }
  }
  for (const [profileId, save] of Object.entries(input.valoridle)) {
    const add = (kind: string, message: string): void => {
      alerts.push({ key: `valoridle:${profileId}:${kind}`, gameId: 'valoridle', profileId, message });
    };
    const chests = save.dungeonChests + Object.values(save.chests).reduce((sum, n) => sum + n, 0);
    if (save.itemCap > 0 && save.items >= save.itemCap) {
      add('items-full', L`Mochila cheia: ${save.items} de ${save.itemCap} itens.`);
    } else if (save.itemCap > 0 && save.items >= save.itemCap * BAG_ALMOST_FULL) {
      add('items', L`Mochila quase cheia: ${save.items} de ${save.itemCap} itens.`);
    } else if (save.itemCap > 0 && chests >= MANY_CHESTS && chests * ITEMS_PER_CHEST > save.itemCap - save.items) {
      add('chest-room', L`${chests} baús para abrir e só ${save.itemCap - save.items} vagas de item. Combine ou venda antes.`);
    }
    if (save.heroCap > 0 && save.heroes >= save.heroCap) {
      add('heroes-full', L`Sem espaço para heróis: ${save.heroes} de ${save.heroCap}.`);
    } else if (save.heroCap > 0 && save.heroes >= save.heroCap * BAG_ALMOST_FULL) {
      add('heroes', L`Quase sem espaço para heróis: ${save.heroes} de ${save.heroCap}.`);
    }
    if (save.vipEnd !== null && save.vipEnd > now && save.vipEnd - now <= VIP_WARNING_MS) {
      add('vip', L`O VIP acaba em menos de 24 horas.`);
    }
    if (save.savedAt !== null && now - save.savedAt >= SAVE_STUCK_MS) {
      add('stuck', L`O jogo não salva há mais de 15 minutos: pode ter caído ou aberto em outro lugar.`);
    }
    if (!save.advancing && isValorBoss(save.stage) && save.power !== null && !chestStillDrops(save.power, save.stage)) {
      add(
        'no-chest',
        save.chestStage && save.chestStage.stage !== save.stage
          ? L`O time ficou forte demais para o baú desta fase. Melhor chefe com baú: ${save.chestStage.name}.`
          : L`O time ficou forte demais para o baú desta fase. Simule as fases para achar outra.`,
      );
    }
    if (save.stuck) {
      const { stage, losses } = save.stuck;
      const boss = input.valorBoss?.[profileId];
      add(
        `boss-${stage}`,
        boss?.stage === stage
          ? L`Travado no chefe da fase ${stage}: ${losses} derrotas, nenhuma vitória. Chance simulada: ${Math.round(boss.wins * 100)}%.`
          : L`Travado no chefe da fase ${stage}: ${losses} derrotas, nenhuma vitória.`,
      );
    }
  }
  return alerts;
}

/** Only what was not already a problem in the previous check. */
export function newHubAlerts(previous: ReadonlySet<string>, current: readonly HubAlert[]): HubAlert[] {
  return current.filter((alert) => !previous.has(alert.key));
}
