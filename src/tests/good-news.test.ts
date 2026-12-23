import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { goodNews, goodNewsOn, type GoodNewsInput } from '../shared/good-news';
import type { PokeIdleProfileSummary } from '../shared/pokeidle';
import type { ValorIdleSummary } from '../shared/valoridle';

const poke = (shinies: number): PokeIdleProfileSummary => ({ session: { shiniesCaught: shinies } }) as unknown as PokeIdleProfileSummary;
const valor = (frontier: number, stuck: number | null, toCollect = 0): ValorIdleSummary => ({ frontier, stuck: stuck === null ? null : { stage: stuck, losses: 3 }, toCollect }) as unknown as ValorIdleSummary;
const input = (shinies: number, frontier: number, stuck: number | null, toCollect: number, finishedAt: number | null): GoodNewsInput => ({
  pokeidle: { p: poke(shinies) },
  valoridle: { v: valor(frontier, stuck, toCollect) },
  analyses: { v: { kind: 'new', error: null, status: 'idle', timing: { new: { queuedAt: 0, startedAt: 1_000, finishedAt } } } },
});

describe('good news', () => {
  it('announces only what is new since the last check, never at the first one', () => {
    const first = goodNews(null, input(2, 199, 199, 0, 5_000));
    assert.deepEqual(first.news, []);
    const second = goodNews(first.memory, input(3, 199, 199, 1, 5_000));
    assert.deepEqual(second.news.map((one) => one.kind), ['shiny', 'sale']);
    const third = goodNews(second.memory, input(3, 199, null, 1, 200_000));
    assert.deepEqual(third.news.map((one) => one.kind), ['analysis']);
    assert.match(third.news[0].message, /3 min 20 s/);
    const fourth = goodNews(third.memory, input(0, 201, null, 0, 200_000));
    assert.deepEqual(fourth.news.map((one) => [one.kind, one.message.includes('199')]), [['boss', true]]);
    assert.deepEqual(goodNews(fourth.memory, input(0, 202, null, 0, 200_000)).news, []);
  });

  it('tells the analyses once, when the last account ends', () => {
    const state = (a: number | null, b: number | null, running: boolean): GoodNewsInput => ({
      pokeidle: {},
      valoridle: {},
      analyses: {
        a: { kind: 'new', error: null, status: 'idle', timing: { new: { queuedAt: 0, startedAt: 0, finishedAt: a } } },
        b: { kind: 'new', error: null, status: running ? 'running' : 'idle', timing: { new: { queuedAt: 0, startedAt: 0, finishedAt: b } } },
      },
    });
    const first = goodNews(null, state(null, null, true));
    const second = goodNews(first.memory, state(60_000, null, true));
    assert.deepEqual(second.news, []);
    const third = goodNews(second.memory, state(60_000, 120_000, false));
    assert.deepEqual(third.news.map((one) => one.message), ['Análises prontas em 2 contas, em 2 min 0 s.']);
  });

  it('says nothing about what was only not read yet', () => {
    type Poke = GoodNewsInput['pokeidle'][string];
    type Valor = GoodNewsInput['valoridle'][string];
    const run = (shinies: Array<number | null>, collect: Array<number | undefined>): string[] => {
      let memory: Parameters<typeof goodNews>[0] = null;
      const said: string[] = [];
      shinies.forEach((shiniesCaught, look) => {
        const one = goodNews(memory, {
          pokeidle: { p: { session: shiniesCaught === null ? null : { shiniesCaught } } as unknown as Poke },
          valoridle: { v: { frontier: 10, stuck: null, toCollect: collect[look] } as unknown as Valor },
          analyses: {},
        });
        memory = one.memory;
        said.push(...one.news.map(({ message }) => message));
      });
      return said;
    };
    assert.deepEqual(run([null, 3, null, 3], [undefined, 2, undefined, 2]), []);
    assert.deepEqual(run([3, null, 4], [0, undefined, 0]), ['Shiny capturado! 4 nesta sessão.']);
    assert.equal(run([0, 0], [0, 1]).length, 1);
  });

  it('starts every kind on', () => {
    assert.equal(goodNewsOn(undefined, 'shiny'), true);
    assert.equal(goodNewsOn({ shiny: false }, 'shiny'), false);
  });
});
