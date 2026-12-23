import { readDataFile, writeDataFile } from '../config/safe-file';
import { L } from '../shared/messages';
import { decideFarm, farmMemoryToKeep, newFarmMemory, readFarm, restoreFarmMemory, samePower, type FarmHint, type FarmMemory, type ValorFarmState } from '../shared/valoridle-farm';
import { valorStageActions } from '../shared/valoridle-swaps';
import type { ValorGameDeps } from './valor-actions';
import { dataFile } from './valoridle';

interface Deps extends ValorGameDeps {
  /** The routine look, without waking a sleeping page; `inspect` when not given. */
  glance?: ValorGameDeps['inspect'];
  /** Accounts with the farm switched on. */
  enabled: () => string[];
  turnOff: (profileId: string) => void;
  /** Chest bosses already simulated for this account. */
  simulated?: (profileId: string) => FarmHint | null;
  /** A new simulation of them on this many workers: resolves when it ends, false when it did not start. */
  simulate?: (profileId: string, workers: number) => Promise<boolean | void>;
  /** That simulation is waiting behind another analysis. */
  inLine?: (profileId: string) => boolean;
  /** Something only the person can solve. */
  notify: (profileId: string, text: string) => void;
  /** What the farm learned of each account, kept on disk; null keeps nothing. By default in the hub's data folder. */
  memoryFile?: string | null;
  /** The hub's own record of the person's last touch: the page's one starts only at its first look. */
  inputAt?: (profileId: string) => number;
}

const LOOK_MS = 40_000;
/** Night mode: a change of stage waits up to two minutes more. */
const NIGHT_LOOK_MS = 120_000;
/** While the person uses the game, nothing is pressed. */
const PERSON_MS = 2 * 60_000;
const KEPT_LOG = 12;
/** The simulation is of the team of that moment: a stronger one asks for another, not more often than this. */
const SIMULATE_AGAIN_MS = 30 * 60_000;
const NIGHT_SIMULATE_AGAIN_MS = 2 * 60 * 60_000;
/** The team changed while the simulation fought: the next one comes this soon, not at once. */
const RESIMULATE_SOON_MS = 5 * 60_000;
const WORKERS = 2;
const NIGHT_WORKERS = 1;
/** A quick simulation is used in the same look; a longer one is waited for in the next looks, pressing nothing. */
const SIMULATION_WAIT_MS = 60_000;

interface Account {
  memory: FarmMemory;
  state: ValorFarmState;
  busy: boolean;
  simulatedAt: number;
  /** The simulation of this account still running. */
  simulation: Promise<unknown> | null;
}

/** Looks at each account with the farm on and presses the game's own stage buttons when it must move. */
export class ValorFarm {
  private readonly accounts = new Map<string, Account>();
  private timer: NodeJS.Timeout;
  private disposed = false;
  private night = false;
  private readonly memoryFile: string | null;
  /** On disk, by account: written at each change of phase or event, never at each look. */
  private readonly kept = new Map<string, unknown>();

  constructor(private readonly deps: Deps) {
    this.memoryFile = deps.memoryFile === undefined ? dataFile('valoridle-farm.json') : deps.memoryFile;
    const saved = this.memoryFile ? readDataFile(this.memoryFile) : undefined;
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) for (const [id, raw] of Object.entries(saved)) this.kept.set(id, raw);
    this.timer = setInterval(() => this.look(), LOOK_MS);
  }

  get snapshot(): Record<string, ValorFarmState> {
    return Object.fromEntries([...this.accounts].map(([id, { state }]) => [id, state]));
  }

  /** In the middle of a look: the page must not be reloaded now. */
  isBusy(profileId: string): boolean {
    return this.accounts.get(profileId)?.busy === true;
  }

  /** Night mode: fewer looks, fewer simulations, and on one worker. */
  setNight(on: boolean): void {
    if (this.night === on || this.disposed) return;
    this.night = on;
    clearInterval(this.timer);
    this.timer = setInterval(() => this.look(), on ? NIGHT_LOOK_MS : LOOK_MS);
  }

  /** Starts over: switched on or off by the person, or "continue now". */
  restart(profileId: string): void {
    const old = this.accounts.get(profileId);
    if (!this.deps.enabled().includes(profileId)) {
      this.accounts.delete(profileId);
      // Switched off: like before, switching on again starts from nothing.
      if (this.kept.delete(profileId)) this.write();
      this.deps.onChange();
      return;
    }
    if (old) Object.assign(old.memory, { pause: null });
    if (old?.state.status === 'stopped') this.accounts.delete(profileId);
    void this.step(profileId);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    clearInterval(this.timer);
    // The measures of the last minutes go too.
    const now = (this.deps.now ?? Date.now)();
    for (const [id, { memory }] of this.accounts) this.kept.set(id, farmMemoryToKeep(memory, now));
    if (this.accounts.size > 0) this.write();
  }

  private write(): void {
    if (!this.memoryFile) return;
    try {
      writeDataFile(this.memoryFile, JSON.stringify(Object.fromEntries(this.kept)));
    } catch (error) {
      console.error('[valoridle] farm memory not kept:', error instanceof Error ? error.message : error);
    }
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
    const account: Account = this.accounts.get(profileId) ?? {
      memory: restoreFarmMemory(this.kept.get(profileId), now) ?? newFarmMemory(now),
      state: { status: 'waiting', text: L`Lendo a conta…`, detail: '', paused: false, log: [] },
      busy: false,
      simulatedAt: 0,
      simulation: null,
    };
    if (account.busy || this.disposed) return;
    this.accounts.set(profileId, account);
    account.busy = true;
    // The screen hears only of what changed: most looks end as they began.
    const show = (status: ValorFarmState['status'], text: string, detail = '', event: string | null = null): void => {
      const was = account.state;
      const log = event ? [{ at: now, text: event }, ...was.log].slice(0, KEPT_LOG) : was.log;
      const paused = account.memory.pause?.why === 'person';
      account.state = { status, text, detail, paused, log };
      if (this.disposed || (was.status === status && was.text === text && was.detail === detail && was.paused === paused && was.log === log)) return;
      this.deps.onChange();
    };
    try {
      const page = await (this.deps.glance ?? this.deps.inspect)(profileId);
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
      if (now - Math.max(page.inputAt, this.deps.inputAt?.(profileId) ?? 0) < PERSON_MS) return show('waiting', L`Você está mexendo no jogo: espero 2 minutos sem toque.`);
      // Nothing is decided by guess while the simulation of this team is still fighting.
      if (account.simulation) return show('running', this.deps.inLine?.(profileId) ? L`Espero a análise de outra conta terminar para simular os chefes desta. O time segue lutando onde está.` : L`Simulando os chefes com baú para achar o que mais rende XP…`);
      let read = readFarm((await this.deps.read(profileId)) ?? '');
      if (!read) return show('waiting', L`Esperando a conta abrir no hub.`);
      const again = this.night ? NIGHT_SIMULATE_AGAIN_MS : SIMULATE_AGAIN_MS;
      if (this.deps.simulate && read.power > 0 && !samePower(this.deps.simulated?.(profileId)?.power ?? 0, read.power) && now - account.simulatedAt >= again) {
        const before = account.simulatedAt;
        account.simulatedAt = now;
        show('running', L`Simulando os chefes com baú para achar o que mais rende XP…`);
        const ran = await this.simulation(account, profileId, read.power);
        if (ran === 'running') return;
        // Another account was in the simulator: this one tries again at a next look.
        if (ran === false) account.simulatedAt = before;
        read = readFarm((await this.deps.read(profileId)) ?? '') ?? read;
      }
      read.simulated = this.deps.simulated?.(profileId) ?? null;
      const { action, memory, text, detail, event } = decideFarm(read, account.memory, now);
      if (action.kind !== 'stay') {
        const pressed = await this.deps
          .runExclusive(profileId, async (): Promise<'done' | 'busy' | 'person'> => {
            await this.deps.wake?.(profileId).catch(() => undefined);
            // A refine or a swap may have held the turn: the person or the farm itself may be elsewhere now.
            const still = await this.deps.inspect(profileId);
            // Switched off and on meanwhile: another look has this account now.
            if (this.disposed || this.accounts.get(profileId) !== account || !this.deps.enabled().includes(profileId) || !still || still.needs || still.fight) return 'busy';
            // The simulation and the turn may have taken minutes, and the save on disk is up to 30 s old: only the touch tells.
            if ((this.deps.now ?? Date.now)() - Math.max(still.inputAt, this.deps.inputAt?.(profileId) ?? 0) < PERSON_MS) return 'person';
            const then = readFarm((await this.deps.read(profileId)) ?? '');
            if (then?.stage !== read.stage || then.advancing !== read.advancing) return 'busy';
            // The person's apply or pets went first: the choice was made for the old team.
            if (then.setup !== read.setup || (then.power !== read.power && !samePower(then.power, read.power))) return 'busy';
            for (const step of valorStageActions(action.kind === 'stage' ? action.stage : null)) await this.deps.press(profileId, step);
            return 'done';
          })
          .catch(() => 'busy' as const);
        // Not pressed, not decided: the next look starts from the same place.
        if (pressed === 'person') return show('waiting', L`Você está mexendo no jogo: espero 2 minutos sem toque.`);
        if (pressed !== 'done') return show('waiting', L`Esperando outra ação desta conta terminar.`);
      }
      const moved = event !== null || memory.phase !== account.memory.phase || memory.stage !== account.memory.stage || memory.block !== account.memory.block;
      account.memory = memory;
      if (moved) {
        this.kept.set(profileId, farmMemoryToKeep(memory, now));
        this.write();
      }
      show(memory.pause ? 'waiting' : 'running', text, detail, event);
    } catch (error) {
      console.error('[valoridle] farm look failed:', error instanceof Error ? error.message : error);
    } finally {
      account.busy = false;
      if (!this.deps.enabled().includes(profileId) && account.state.status !== 'stopped') this.accounts.delete(profileId);
    }
  }

  /** Starts the simulation and waits a little for it: 'running' when it goes on after that. */
  private async simulation(account: Account, profileId: string, power: number): Promise<boolean | void | 'running'> {
    let ended = false;
    const run = this.deps.simulate!(profileId, this.night ? NIGHT_WORKERS : WORKERS)
      .then(async (ran) => {
        // The team changed while it fought: what it found is of the old one, so it runs again soon.
        const after = ran === false ? null : readFarm((await this.deps.read(profileId)) ?? '');
        // Not at once: an account that grows fast would chain simulations and never press. Again in 5 minutes.
        if (after && !samePower(power, after.power) && !samePower(this.deps.simulated?.(profileId)?.power ?? 0, after.power)) {
          account.simulatedAt = Math.min(account.simulatedAt, Date.now() + RESIMULATE_SOON_MS - (this.night ? NIGHT_SIMULATE_AGAIN_MS : SIMULATE_AGAIN_MS));
        }
        return ran;
      })
      .catch(() => undefined)
      .finally(() => {
        ended = true;
        account.simulation = null;
      });
    account.simulation = run;
    let limit: NodeJS.Timeout | undefined;
    const waited = this.deps.wait ? this.deps.wait(SIMULATION_WAIT_MS) : new Promise<void>((resolve) => (limit = setTimeout(resolve, SIMULATION_WAIT_MS)));
    const ran = await Promise.race([run, waited.then(() => 'running' as const)]);
    clearTimeout(limit);
    return ended ? (ran === 'running' ? undefined : ran) : 'running';
  }
}
