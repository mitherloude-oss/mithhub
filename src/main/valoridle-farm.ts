import { L } from '../shared/messages';
import { decideFarm, newFarmMemory, readFarm, samePower, type FarmHint, type FarmMemory, type ValorFarmState } from '../shared/valoridle-farm';
import { valorStageActions } from '../shared/valoridle-swaps';
import type { ValorGameDeps } from './valor-actions';

interface Deps extends ValorGameDeps {
  /** Accounts with the farm switched on. */
  enabled: () => string[];
  turnOff: (profileId: string) => void;
  /** Chest bosses already simulated for this account, and a new simulation of them (a few seconds). */
  simulated?: (profileId: string) => FarmHint | null;
  simulate?: (profileId: string) => Promise<void>;
  /** Something only the person can solve. */
  notify: (profileId: string, text: string) => void;
}

const LOOK_MS = 40_000;
/** While the person uses the game, nothing is pressed. */
const PERSON_MS = 2 * 60_000;
const KEPT_LOG = 12;
/** The simulation is of the team of that moment: a stronger one asks for another, not more often than this. */
const SIMULATE_AGAIN_MS = 30 * 60_000;

interface Account {
  memory: FarmMemory;
  state: ValorFarmState;
  busy: boolean;
  simulatedAt: number;
}

/** Looks at each account with the farm on and presses the game's own stage buttons when it must move. */
export class ValorFarm {
  private readonly accounts = new Map<string, Account>();
  private readonly timer: NodeJS.Timeout;
  private disposed = false;

  constructor(private readonly deps: Deps) {
    this.timer = setInterval(() => this.look(), LOOK_MS);
  }

  get snapshot(): Record<string, ValorFarmState> {
    return Object.fromEntries([...this.accounts].map(([id, { state }]) => [id, state]));
  }

  /** Starts over: switched on or off by the person, or "continue now". */
  restart(profileId: string): void {
    const old = this.accounts.get(profileId);
    if (!this.deps.enabled().includes(profileId)) {
      this.accounts.delete(profileId);
      this.deps.onChange();
      return;
    }
    if (old) Object.assign(old.memory, { pause: null });
    if (old?.state.status === 'stopped') this.accounts.delete(profileId);
    void this.step(profileId);
  }

  dispose(): void {
    this.disposed = true;
    clearInterval(this.timer);
  }

  private look(): void {
    const on = this.deps.enabled();
    // Who stopped by itself stays on screen with the reason.
    for (const [id, { state }] of this.accounts) if (!on.includes(id) && state.status !== 'stopped') this.accounts.delete(id);
    for (const id of on) void this.step(id);
  }

  /** One look at one account. Each runs alone: a slow one holds nobody. */
  async step(profileId: string): Promise<void> {
    const now = (this.deps.now ?? Date.now)();
    const account: Account = this.accounts.get(profileId) ?? { memory: newFarmMemory(now), state: { status: 'waiting', text: L`Lendo a conta…`, detail: '', paused: false, log: [] }, busy: false, simulatedAt: 0 };
    if (account.busy || this.disposed) return;
    this.accounts.set(profileId, account);
    account.busy = true;
    const show = (status: ValorFarmState['status'], text: string, detail = '', event: string | null = null): void => {
      const log = event ? [{ at: now, text: event }, ...account.state.log].slice(0, KEPT_LOG) : account.state.log;
      account.state = { status, text, detail, paused: account.memory.pause?.why === 'person', log };
      if (!this.disposed) this.deps.onChange();
    };
    try {
      const page = await this.deps.inspect(profileId);
      if (!page) return show('waiting', L`Esperando a conta abrir no hub.`);
      if (page.needs === 'human') {
        const text = L`O jogo pediu uma verificação de humano: parei tudo. Responda no jogo.`;
        this.deps.turnOff(profileId);
        show('stopped', text, '', text);
        this.deps.notify(profileId, text);
        return;
      }
      if (page.needs) {
        const text = L`O jogo pediu login: entre na conta para o farm continuar.`;
        const first = account.state.text !== text;
        show('waiting', text, '', first ? text : null);
        if (first) this.deps.notify(profileId, text);
        return;
      }
      if (page.fight) return show('waiting', L`O jogo está em outra luta (${page.fight}). Volto quando ela terminar.`);
      if (now - page.inputAt < PERSON_MS) return show('waiting', L`Você está mexendo no jogo: espero 2 minutos sem toque.`);
      let read = readFarm((await this.deps.read(profileId)) ?? '');
      if (!read) return show('waiting', L`Esperando a conta abrir no hub.`);
      if (this.deps.simulate && read.power > 0 && !samePower(this.deps.simulated?.(profileId)?.power ?? 0, read.power) && now - account.simulatedAt >= SIMULATE_AGAIN_MS) {
        account.simulatedAt = now;
        show('running', L`Simulando os chefes com baú para achar o que mais rende XP…`);
        await this.deps.simulate(profileId).catch(() => undefined);
        read = readFarm((await this.deps.read(profileId)) ?? '') ?? read;
      }
      read.simulated = this.deps.simulated?.(profileId) ?? null;
      const { action, memory, text, detail, event } = decideFarm(read, account.memory, now);
      if (action.kind !== 'stay') {
        const pressed = await this.deps
          .runExclusive(profileId, async () => {
            // A refine or a swap may have held the turn: the person or the farm itself may be elsewhere now.
            const still = await this.deps.inspect(profileId);
            if (this.disposed || !this.deps.enabled().includes(profileId) || !still || still.needs || still.fight) return false;
            const then = readFarm((await this.deps.read(profileId)) ?? '');
            if (then?.stage !== read.stage || then.advancing !== read.advancing) return false;
            for (const step of valorStageActions(action.kind === 'stage' ? action.stage : null)) await this.deps.press(profileId, step);
            return true;
          })
          .catch(() => false);
        // Not pressed, not decided: the next look starts from the same place.
        if (!pressed) return show('waiting', L`Esperando outra ação desta conta terminar.`);
      }
      account.memory = memory;
      show(memory.pause ? 'waiting' : 'running', text, detail, event);
    } catch (error) {
      console.error('[valoridle] farm look failed:', error instanceof Error ? error.message : error);
    } finally {
      account.busy = false;
      if (!this.deps.enabled().includes(profileId) && account.state.status !== 'stopped') this.accounts.delete(profileId);
    }
  }
}
