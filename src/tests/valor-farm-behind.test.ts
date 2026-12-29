import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import * as valorLab from '../main/valor-lab';
import { personAnalysisCores } from '../main/valor-lab';
import { ValorIdleManager } from '../main/valoridle';

type Job = { profileId: string; kind: string; workers: number | null };
type Internals = {
  simulate: (job: Job) => Promise<Record<string, unknown>>;
  stopLab: (() => void) | null;
};

/** The simulator, held by hand: each job waits until the test lets it end, or until it is stopped. */
function heldSimulator(hub: ValorIdleManager) {
  const ran: string[] = [];
  const open = new Map<string, () => void>();
  const inside = hub as unknown as Internals;
  inside.simulate = (job) => {
    const name = `${job.kind}:${job.profileId}`;
    ran.push(name);
    return new Promise((resolve, reject) => {
      inside.stopLab = () => reject(new Error('stopped'));
      open.set(name, () => resolve(job.kind === 'stages' ? {} : { resultKind: job.kind }));
    });
  };
  const end = (name: string) => open.get(name)?.();
  return { ran, end };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 10));

describe('the farm simulates behind the person', () => {
  let hub: ValorIdleManager | null = null;
  afterEach(() => hub?.dispose());

  it('leaves the account free while the farm simulates, and the person goes first', async () => {
    hub = new ValorIdleManager('no-folder', null, () => {}, undefined, { stagesFile: null });
    const sim = heldSimulator(hub);
    const farm = hub.simulateStages('a', 1);
    await tick();
    assert.deepEqual(sim.ran, ['stages:a']);
    // The pets button and the confirm question depend on this: the farm does not make the account busy.
    assert.equal(hub.snapshot.analyses.a?.status ?? 'idle', 'idle');

    await hub.analyze(['a'], 'pets');
    await tick();
    // The farm's run stopped, the person's analysis took the simulator, and the farm waits in line.
    assert.deepEqual(sim.ran, ['stages:a', 'pets:a']);
    assert.equal(hub.snapshot.analyses.a?.status, 'running');
    assert.equal(hub.snapshot.analyses.a?.error ?? null, null);

    sim.end('pets:a');
    await tick();
    assert.deepEqual(sim.ran, ['stages:a', 'pets:a', 'stages:a']);
    assert.equal(hub.snapshot.analyses.a?.status, 'idle');
    assert.equal(hub.snapshot.analyses.a?.resultKind, 'pets');

    sim.end('stages:a');
    assert.equal(await farm, true);
    assert.equal(hub.snapshot.analyses.a?.resultKind, 'pets');
  });

  it('stops the farm run that was still reading the save as soon as its lab starts, once', async () => {
    hub = new ValorIdleManager('no-folder', null, () => {}, undefined, { stagesFile: null });
    const real = { leanValorGame: valorLab.leanValorGame, startValorLab: valorLab.startValorLab };
    const labs: string[] = [];
    const ends = new Map<string, () => void>();
    let stopped = 0;
    Object.assign(valorLab, {
      leanValorGame: async () => ({ build: 'b' }),
      startValorLab: (_game: unknown, job: { entry: string }) => {
        labs.push(job.entry);
        let stop = (): void => undefined;
        const result = new Promise<string>((resolve, reject) => {
          ends.set(job.entry, () => resolve('{}'));
          stop = () => {
            stopped += 1;
            reject(new Error('stopped'));
          };
        });
        return { result, stop, cores: 1 };
      },
    });
    try {
      const save = JSON.stringify({ party: [1], heroes: [{ id: 1, lv: 40 }], items: [], prog: { max: 20, cur: 9 }, pad: 'x'.repeat(300) });
      let open = (): void => undefined;
      const first = new Promise<void>((resolve) => (open = resolve));
      let reads = 0;
      // The farm's first reading of the save is held: the person asks while it is still there.
      (hub as unknown as { read: () => Promise<unknown> }).read = async () => {
        if (reads++ === 0) await first;
        return { save, build: 'b', market: [], dia: null, collect: null };
      };
      const farm = hub.simulateStages('a', 1);
      await tick();
      await hub.analyze(['a'], 'new');
      open();
      await tick();
      // Stopped right at its start; the person's analysis took the simulator, without an error.
      assert.deepEqual(labs, ['fases.js', 'carregador.js']);
      assert.equal(stopped, 1);
      assert.equal(hub.snapshot.analyses.a?.status, 'running');
      assert.equal(hub.snapshot.analyses.a?.error ?? null, null);

      // Between the two steps of the analysis (the pace of the team, then the search) the farm does not get in.
      ends.get('carregador.js')?.();
      await tick();
      assert.deepEqual(labs, ['fases.js', 'carregador.js', 'triagem.js']);
      ends.get('triagem.js')?.();
      await tick();
      // Back in line, the farm's run is not stopped again.
      assert.deepEqual(labs, ['fases.js', 'carregador.js', 'triagem.js', 'fases.js']);
      assert.equal(stopped, 1);
      ends.get('fases.js')?.();
      assert.equal(await farm, true);
    } finally {
      Object.assign(valorLab, real);
    }
  });

  it('does not start a second farm run for an account already in line', async () => {
    hub = new ValorIdleManager('no-folder', null, () => {}, undefined, { stagesFile: null });
    const sim = heldSimulator(hub);
    void hub.simulateStages('a', 1);
    await tick();
    assert.equal(await hub.simulateStages('a', 1), false);
    sim.end('stages:a');
  });
});


describe('cores for the analysis the person asks for', () => {
  it('leaves two cores free while the PC is in use, all when it is idle or at night', () => {
    assert.equal(personAnalysisCores(10, false), 12);
    assert.equal(personAnalysisCores(299, false), 12);
    assert.equal(personAnalysisCores(300, false), Number.POSITIVE_INFINITY);
    assert.equal(personAnalysisCores(0, true), Number.POSITIVE_INFINITY);
  });
});
