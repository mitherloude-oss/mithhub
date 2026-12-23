import { L } from '../shared/messages';
import { parseValorSave, refineLevel, type ValorRefineTarget } from '../shared/valoridle-actions';
import { valorHeroName, valorItemName } from '../shared/valoridle-export';
import { isOnValorStage, valorActions, valorStageActions, type ValorAction, type ValorSetup } from '../shared/valoridle-swaps';
import type { ValorPageState } from '../shared/valoridle-jobs';
import type { ValorGameDeps } from './valor-actions';

type Deps = Pick<ValorGameDeps, 'read' | 'press' | 'inspect' | 'wait'>;
type Row = Record<string, unknown>;

const TRIES = 3;
const SETTLE_MS = 1_200;
const LOOK_MS = 2_500;
/** A dungeon lasts 2 minutes and the guild boss a little more: whoever asked waits for the end. */
const FIGHT_MS = 5 * 60_000;
/** The stage changes at once, unless the server is slow or a fight of another kind started. */
const STAGE_MS = 3 * 60_000;
const STAGE_AGAIN_MS = 20_000;
/** Each group only starts after the save shows the one before it whole. */
const PHASES: ReadonlyArray<ReadonlyArray<string>> = [['partySwap'], ['eqRemove', 'equipTo'], ['ptUneq', 'ptEq'], ['abilSet']];

/** A busy computer answers late: one slow read does not mean the account is closed. */
const ANSWER_TRIES = 4;
async function patiently<T>(deps: Deps, look: () => Promise<T | null>): Promise<T | null> {
  for (let tries = 1; ; tries += 1) {
    const found = await look();
    if (found !== null || tries >= ANSWER_TRIES) return found;
    await pause(deps, SETTLE_MS * tries);
  }
}

const pause = (deps: Deps, ms: number): Promise<void> => (deps.wait ? deps.wait(ms) : new Promise((resolve) => setTimeout(resolve, ms)));

/**
 * The save as the game is right now. It writes it only every 30 s; changing a setting to the value it
 * already has makes it write at once (CHG.fps60, c23_11zv_wboss.js), and nothing else changes.
 */
export async function freshValorSave(deps: Deps, profileId: string, mustWrite = true): Promise<string> {
  const read = async (): Promise<string> => {
    const save = await patiently(deps, async () => {
      const text = await deps.read(profileId);
      return text && parseValorSave(text) ? text : null;
    });
    if (!save) throw new Error(L`Não achei o save: abra o ValorIdle no hub e entre na conta.`);
    return save;
  };
  const before = parseValorSave(await read());
  await deps.press(profileId, { chg: 'fps60', on: (before?.set as Row | undefined)?.fps60 ? 1 : 0 });
  const save = await read();
  // The same hour in both: the game did not write, and nothing can be decided from an old save.
  if (mustWrite && typeof before?.savedAt === 'number' && parseValorSave(save)?.savedAt === before.savedAt) throw new Error(L`O jogo parou de gravar o save: recarregue a conta e tente de novo.`);
  return save;
}

/**
 * Nothing is pressed while the game waits for a person or sleeps. In another fight (dungeon, tower, PvP)
 * the game refuses the change, so this waits for its end; `onWait` hears about it.
 */
export async function assertValorReady(deps: Deps, profileId: string, onWait?: () => void): Promise<ValorPageState> {
  for (let waited = 0; ; waited += LOOK_MS) {
    const page = await patiently(deps, () => deps.inspect(profileId));
    if (!page) throw new Error(L`Não achei o save: abra o ValorIdle no hub e entre na conta.`);
    if (page.needs === 'human') throw new Error(L`O jogo pediu uma verificação de humano: parei tudo. Responda no jogo.`);
    if (page.needs) throw new Error(L`O jogo pediu login: entre na conta e tente de novo.`);
    // Any click would close the nap window, and closing it wakes the account.
    if (parseValorSave((await deps.read(profileId)) ?? '')?.sleep) throw new Error(L`O jogo está no modo soneca: acorde a conta e tente de novo.`);
    if (!page.fight) return page;
    if (waited >= FIGHT_MS) throw new Error(L`O jogo está em outra luta (${page.fight}) há mais de 5 minutos. Tente de novo quando ela terminar.`);
    onWait?.();
    await pause(deps, LOOK_MS);
  }
}

/**
 * True when a hero or a piece of the setup is no longer the one that was analyzed: gone, or with
 * another refine. A piece already refined up to what the analysis asked is still the same one.
 */
export function changedSinceAnalysis(analyzed: string, now: string, setup: ValorSetup, refine: readonly ValorRefineTarget[] = []): boolean {
  const [before, after] = [parseValorSave(analyzed), parseValorSave(now)];
  if (!before || !after) return true;
  const byId = (rows: unknown): Map<unknown, Row> => new Map((rows as Row[]).map((row) => [row.id, row]));
  const [heroes, heroesNow, items, itemsNow] = [byId(before.heroes), byId(after.heroes), byId(before.items), byId(after.items)];
  const goal = new Map(refine.map(({ itemId, to }) => [itemId, to]));
  return Object.entries(setup.heroes).some(([id, hero]) => {
    const [old, current] = [heroes.get(Number(id)), heroesNow.get(Number(id))];
    if (!current || !old || current.a !== old.a || current.r !== old.r) return true;
    return Object.values(hero.eq ?? {}).some((itemId) => {
      const [was, is] = [items.get(itemId), itemsNow.get(itemId)];
      if (!was || !is || was.nm !== is.nm || was.r !== is.r) return true;
      const [from, level] = [refineLevel(was), refineLevel(is)];
      return level !== from && !(level > from && level <= (goal.get(itemId) ?? 0));
    });
  });
}

function nameOf(saveText: string, action: ValorAction): string {
  const save = parseValorSave(saveText);
  const hero = (id: unknown): string => valorHeroName((save?.heroes as Row[]).find((row) => row.id === Number(id))?.a);
  const item = (id: unknown): string => valorItemName((save?.items as Row[]).find((row) => row.id === Number(id))?.nm);
  switch (action.act) {
    case 'partySwap':
      return L`colocar ${hero(action.id)} no time`;
    case 'equipTo':
      return L`equipar ${item(action.id)} em ${hero(action.h)}`;
    case 'eqRemove':
      return L`tirar um item de ${hero(action.h)}`;
    case 'abilSet':
      return L`trocar as habilidades de ${hero(action.id)}`;
    default:
      return L`trocar o pet`;
  }
}

/**
 * Leaves the account exactly as `setup` says, checking in the save after every group of clicks. What
 * did not take is pressed again, three times at most; then it stops and says what was missing.
 */
export async function applyValorSetup(deps: Deps, profileId: string, setup: ValorSetup, options: { strict?: boolean; onProgress?: (left: number, total: number) => void } = {}): Promise<void> {
  const look = async (): Promise<{ save: string; actions: ValorAction[] }> => {
    await assertValorReady(deps, profileId);
    const save = await freshValorSave(deps, profileId);
    const actions = valorActions(save, setup, options.strict);
    if (!actions) throw new Error(L`A conta mudou desde a análise: analise de novo antes de aplicar.`);
    return { save, actions };
  };
  let now = await look();
  const total = now.actions.length;
  options.onProgress?.(total, total);
  for (const phase of PHASES) {
    const pending = (): ValorAction[] => now.actions.filter((action) => phase.includes(action.act ?? ''));
    for (let tries = 0; tries < TRIES && pending().length > 0; tries += 1) {
      for (const action of pending()) await deps.press(profileId, action);
      await pause(deps, SETTLE_MS * (tries + 1));
      now = await look();
      options.onProgress?.(now.actions.length, total);
    }
    const [missing] = pending();
    if (missing) throw new Error(L`O jogo não aceitou: ${nameOf(now.save, missing)}. Parei ali, sem fazer o resto. Tente de novo ou faça essa troca no jogo.`);
  }
}

/**
 * Plays a stage, or goes back to the frontier and advances (null), and only returns when the save shows
 * it. In the campaign the game drops the fight it is in, boss or not, and changes at once; in any other
 * fight it refuses, and the change waits for its end. `onLate` hears that it is taking a while.
 */
export async function goToValorStage(deps: Deps, profileId: string, stage: number | null, onLate?: () => void): Promise<string> {
  await assertValorReady(deps, profileId, onLate);
  const start = parseValorSave(await freshValorSave(deps, profileId));
  if (stage !== null && stage > Number((start?.prog as Row | undefined)?.max)) throw new Error(L`Essa fase ainda não foi liberada nesta conta.`);
  let seen = 0;
  for (let spent = 0, pressed = -STAGE_AGAIN_MS; spent < STAGE_MS; spent += LOOK_MS) {
    await assertValorReady(deps, profileId, onLate);
    // Once is enough: each click starts the stage over. Again only after the game had time to answer.
    if (seen === 0 && spent - pressed >= STAGE_AGAIN_MS) {
      for (const action of valorStageActions(stage)) await deps.press(profileId, action);
      pressed = spent;
    }
    await pause(deps, LOOK_MS);
    const save = await freshValorSave(deps, profileId);
    // The page shows the new stage before the server answers, and goes back if it refuses: look twice.
    // A lost request is sent again by the game itself.
    seen = isOnValorStage(save, stage) ? seen + 1 : 0;
    if (seen === 2) return save;
    if (seen === 0) onLate?.();
  }
  throw new Error(L`O jogo não confirmou a troca de fase em 3 minutos. Confira a internet da conta e tente de novo.`);
}
