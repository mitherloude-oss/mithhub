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
  analyses: { v: { kind: 'new', error: null, timing: { new: { queuedAt: 0, startedAt: 1_000, finishedAt } } } },
});

describe('good news', () => {
  it('announces only what is new since the last check, never at the first one', () => {
    const first = goodNews(null, input(2, 199, 199, 0, 5_000));
    assert.deepEqual(first.news, []);
    const second = goodNews(first.memory, input(3, 199, 199, 1, 5_000));
    assert.deepEqual(second.news.map((one) => one.kind), ['shiny', 'sale']);
    const third = goodNews(second.memory, input(3, 199, null, 1, 200_000));
    assert.deepEqual(third.news.map((one) => one.kind), ['analysis']);
    assert.match(third.news[0].message, /3 min 19 s/);
    const fourth = goodNews(third.memory, input(0, 201, null, 0, 200_000));
    assert.deepEqual(fourth.news.map((one) => [one.kind, one.message.includes('199')]), [['boss', true]]);
    assert.deepEqual(goodNews(fourth.memory, input(0, 202, null, 0, 200_000)).news, []);
  });

  it('starts every kind on', () => {
    assert.equal(goodNewsOn(undefined, 'shiny'), true);
    assert.equal(goodNewsOn({ shiny: false }, 'shiny'), false);
  });
});
