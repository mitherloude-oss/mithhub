import { L } from './messages';
import type { PokeIdleProfileSummary } from './pokeidle';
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
  /** PokeIdle accounts whose Auto XP the hub turned off after the game refused the move 3 times. */
  autoHuntStopped?: string[];
  /** PokeIdle accounts a map move left in the city for over 10 minutes. */
  stranded?: string[];
  /** The same, after the hub stopped trying. */
  abandoned?: string[];
  /** PokeIdle accounts that keep losing the whole team in the same hunt. */
  keepFalling?: string[];
  /** PokeIdle accounts seen hunting since the hub opened: only those can have left a hunt. */
  huntedSinceStart?: string[];
}

/** Supplies about to run out: under 2 hours left, still above zero (zero has its own alert). */
const LOW_SUPPLY_HOURS = 2;
const LEFT_HUNT_MS = 10 * 60_000;

const BAG_ALMOST_FULL = 0.95;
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
    if (account.sessionTaken) add('session-taken', L`A conta foi aberta em outro lugar e parou aqui.`);
    else if (account.status === 'stopped') add('stopped', L`A caça parou.`);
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
  for (const [profileId, save] of Object.entries(input.valoridle)) {
    const add = (kind: string, message: string): void => {
      alerts.push({ key: `valoridle:${profileId}:${kind}`, gameId: 'valoridle', profileId, message });
    };
    if (save.itemCap > 0 && save.items >= save.itemCap * BAG_ALMOST_FULL) {
      add('items', L`Mochila quase cheia: ${save.items} de ${save.itemCap} itens.`);
    }
    if (save.heroCap > 0 && save.heroes >= save.heroCap * BAG_ALMOST_FULL) {
      add('heroes', L`Quase sem espaço para heróis: ${save.heroes} de ${save.heroCap}.`);
    }
    if (save.vipEnd !== null && save.vipEnd > now && save.vipEnd - now <= VIP_WARNING_MS) {
      add('vip', L`O VIP acaba em menos de 24 horas.`);
    }
    if (save.savedAt !== null && now - save.savedAt >= SAVE_STUCK_MS) {
      add('stuck', L`O jogo não salva há mais de 15 minutos: pode ter caído ou aberto em outro lugar.`);
    }
  }
  return alerts;
}

/** Only what was not already a problem in the previous check. */
export function newHubAlerts(previous: ReadonlySet<string>, current: readonly HubAlert[]): HubAlert[] {
  return current.filter((alert) => !previous.has(alert.key));
}
