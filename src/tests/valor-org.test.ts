import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { analyzeOrg } from '../main/valor-org';
import type { ValorLabRun } from '../main/valor-full';
import { orgGone, parseKeptOrg, ValorShare, type ValorOrgSource } from '../shared/valor-org';

const c = { o: 'x' };
const B = 100_000_000;
type Raw = Record<string, unknown>;
const hero = (id: number, a: number, extra: Raw = {}): Raw => ({ id, a, r: 5, lv: 90, ab: [0, 1], eq: {}, c, ...extra });
const item = (id: number, r: number, extra: Raw = {}): Raw => ({ id, nm: 'n', s: 'arma', r, eq: 0, c, ...extra });
/** The game's mark of each thing is only its own, in every account. */
const marked = (n: number, kind: string, things: Raw[]): Raw[] => things.map((thing) => ({ ...thing, c: { o: `${kind}${n}-${thing.id}` } }));
const account = (n: number, heroes: Raw[], items: Raw[], extra: Raw = {}): ValorOrgSource => ({ profileId: `p${n}`, label: `Conta ${n}`, save: JSON.stringify({ vipEnd: 5000, invCap: 200, heroCap: 200, party: [1], heroes: marked(n, 'h', heroes), items: marked(n, 'i', items), ...extra }) });

/** Three accounts with the same numbers inside, as real ones have. */
const accounts = (): ValorOrgSource[] => [
  account(1, [hero(1, 1, { eq: { arma: 10 } }), hero(2, 2)], [item(10, 4, { eq: 1 }), item(11, 6, { vs: 'selo' })]),
  account(2, [hero(1, 1, { eq: { arma: 10 } }), hero(3, 3)], [item(10, 6, { eq: 1 }), item(11, 5), item(12, 3)]),
  account(3, [hero(1, 1, { eq: { arma: 10 } }), hero(4, 4, { eq: { arma: 13 } })], [item(10, 3, { eq: 1 }), item(11, 7, { vs: 'selo' }), item(13, 5, { eq: 4 })], { pvp: { def: [4] } }),
];

/** Always gives the rarest weapon of the bag to the first hero of the team. */
const lab = (fail: (call: string) => boolean = () => false): { run: ValorLabRun; calls: string[]; saves: Raw[] } => {
  const calls: string[] = [];
  const saves: Raw[] = [];
  let at = 0;
  const run: ValorLabRun = async (_entry, args, files) => {
    const report = args.includes('--times');
    if (!report) at += 1;
    const call = `${report ? 'report' : 'search'} ${at}`;
    calls.push(call);
    if (fail(call)) throw new Error('timeout');
    const save = JSON.parse(files.save) as { party: number[]; items: Array<{ id: number; r: number }>; heroes: Raw[] };
    saves.push(save);
    const best = [...save.items].sort((a, b) => b.r - a.r)[0];
    return JSON.stringify({ hoje: { farm: 10, chefe: 0.2 }, depois: { farm: 12, chefe: 0.4 }, push: 49, passos: [], estado: { party: save.party, heroes: { [save.party[0]]: { ab: [0, 1], eq: { arma: best.id } } } } });
  };
  return { run, calls, saves };
};
const options = { heroes: true, memory: '', stopped: () => false, now: () => 1000 };
const brief = (moves: ReadonlyArray<{ from: string; to: string; kind: string; id: number; spare: boolean }>): string[] => moves.map(({ from, to, kind, id, spare }) => `${from}>${to} ${kind} ${id}${spare ? ' spare' : ''}`);

describe('valoridle general analysis', () => {
  it('lets each account choose in order, and gives everything one owner only', async () => {
    const { run, calls } = lab();
    const report = await analyzeOrg(accounts(), run, options);
    // 1 keeps its own sealed weapon (6); 2 keeps its own (6); 3 keeps its sealed one (7).
    assert.deepEqual(calls, ['search 1', 'search 2', 'search 3']);
    assert.deepEqual(brief(report.moves), ['p2>p1 hero 3 spare', 'p2>p1 item 11 spare']);
    assert.deepEqual(report.accounts.map(({ team }) => team[0].pieces.map(({ id, from, fresh }) => [id, from, fresh])), [[[11, '', true]], [[10, '', false]], [[11, '', true]]]);
  });

  it('never offers what has the seal, and measures against the team of today who lost something', async () => {
    const all = accounts();
    all[0] = account(1, [hero(1, 1, { eq: { arma: 10 } })], [item(10, 4, { eq: 1 })]);
    const { run, calls, saves } = lab();
    const report = await analyzeOrg(all, run, options);
    // 1 takes the weapon in use in 2; 2 then takes the next best one, and 3 keeps its sealed one.
    assert.deepEqual(calls, ['search 1', 'search 2', 'report 2', 'search 3']);
    assert.ok(!(saves[0].items as Array<{ id: number }>).some(({ id }) => id === 3 * B + 11));
    assert.ok(brief(report.moves).includes('p2>p1 item 10'));
    assert.deepEqual(report.moves.filter(({ spare }) => !spare).length, 1);
    assert.equal(new Set(report.moves.map(({ from, kind, id }) => `${from}${kind}${id}`)).size, report.moves.length);
    // What account 1 stopped using went down to the bag of the next one.
    assert.ok((saves[1].items as Array<{ id: number }>).some(({ id }) => id === B + 10));
    // Today's team fights with what it has today, and the piece that left does not come back in the last one.
    assert.ok((saves[2].items as Array<{ id: number }>).some(({ id }) => id === 10));
    assert.deepEqual(report.accounts[1].team[0].pieces.map(({ id }) => id), [11]);
  });

  it('without heroes offers only pieces, and each team keeps its own heroes', async () => {
    const { run, saves } = lab();
    const report = await analyzeOrg(accounts(), run, { ...options, heroes: false });
    assert.equal(report.heroes, false);
    assert.ok(saves.every((save) => (save.heroes as Array<{ id: number }>).every(({ id }) => id < B)));
    assert.ok(report.accounts.every(({ team }) => team.every(({ from }) => from === '')));
  });

  it('keeps apart what is used only in PvP, and sends no leftover below Legendary', async () => {
    const report = await analyzeOrg(accounts(), lab().run, options);
    const sent = brief(report.moves);
    assert.ok(!sent.some((line) => /p3>p1 (hero 4|item 13)/.test(line)));
    assert.ok(!sent.some((line) => /item 12/.test(line)));
    assert.deepEqual(report.accounts.map(({ held, bag }) => [held, bag.items, bag.heroes]), [[1, 3, 3], [0, 2, 1], [1, 3, 2]]);
  });

  it('keeps the team of an account that could not be searched, but not when the person stopped or the main one failed', async () => {
    const report = await analyzeOrg(accounts(), lab((call) => call.endsWith('2')).run, options);
    assert.deepEqual([report.accounts[1].score, report.accounts[1].team[0].pieces.map(({ id }) => id)], [null, [10]]);
    assert.equal(report.accounts[2].score?.after.farm, 12);
    assert.deepEqual(report.accounts[2].score?.leveled.before, { farm: 10, boss: 0.2 });
    await assert.rejects(analyzeOrg(accounts(), lab((call) => call === 'search 1').run, options));
    await assert.rejects(analyzeOrg(accounts(), lab((call) => call === 'search 2').run, { ...options, stopped: () => true }), /timeout/);
  });

  it('tells the search what a trade costs: room in one that already takes something away is free', async () => {
    const asked: unknown[] = [];
    const { run } = lab();
    const all = accounts();
    all[0] = account(1, [hero(1, 1, { eq: { arma: 10 } })], [item(10, 4, { eq: 1 })]);
    const report = await analyzeOrg(all, async (entry, args, files) => {
      if (files.trocas) asked.push(JSON.parse(files.trocas).vagas);
      const text = await run(entry, args, files);
      return files.trocas && asked.length === 1 ? JSON.stringify({ ...JSON.parse(text), economia: { trocas: 1, pecas: 2 } }) : text;
    }, options);
    // 1 takes a piece of 2, so four of 1 may go back in the same trade.
    assert.deepEqual(asked, [{ 2: 0, 3: 0 }, { 1: 4, 3: 0 }, { 1: 0, 2: 0 }]);
    assert.deepEqual(report.accounts.map(({ thrift }) => thrift), [{ trades: 1, pieces: 2 }, null, null]);
  });

  it('says who gives EXP to a hero that arrives low: the strongest one left over that the game accepts', () => {
    const low = hero(5, 5, { lv: 1 });
    const share = (extra: Raw): ReturnType<ValorShare['account']> & { sent: string[] } => {
      const one = new ValorShare([account(1, [hero(1, 1)], [], { cons: { xp50: 1 } }), account(2, [hero(1, 1), low], []), account(3, [hero(1, 1), hero(6, 6, { lv: 120, r: 6 }), hero(7, 7, { lv: 115, r: 3, ...extra }), hero(8, 8, { lv: 60 })], [])]);
      one.settle(0, { party: [2 * B + 5], heroes: {} });
      one.settle(1, { party: [1], heroes: {} });
      one.settle(2, { party: [1], heroes: {} });
      const moves = one.moves(0);
      return { ...one.account(0, moves, null, 0), sent: brief(moves) };
    };
    // 6 is stronger but rarer than who receives; 7 goes to be spent, not to be combined.
    const [feed] = share({}).feeds;
    assert.deepEqual([feed.from, feed.id, feed.to, feed.options.map(({ percent, owned }) => [percent, owned])], ['p3', 7, 5, [[10, 0], [20, 0], [30, 0], [50, 1], [80, 0]]]);
    assert.ok(feed.options[0].level > 1 && feed.options[2].level > feed.options[1].level);
    assert.deepEqual(share({}).sent.filter((line) => line.includes('hero 7')), ['p3>p1 hero 7']);
    // Only a little stronger than one that is already there: not worth its place in a trade.
    assert.deepEqual([share({ lv: 92 }).feeds[0].from, share({ lv: 92 }).feeds[0].id], ['', 1]);
    // Sealed, it cannot leave its account: the hero that the main one stopped using is the next strongest.
    assert.deepEqual([share({ vs: 'selo' }).feeds[0].from, share({ vs: 'selo' }).feeds[0].id], ['', 1]);
  });

  it('says where else the hero that gives its EXP is used', () => {
    const one = new ValorShare([account(1, [hero(1, 1, { lv: 120 }), hero(2, 2, { lv: 1 })], [], { gbt: [1], twt: [1] }), account(2, [hero(1, 1)], [])]);
    one.settle(0, { party: [2], heroes: {} });
    one.settle(1, { party: [1], heroes: {} });
    const [feed] = one.account(0, one.moves(0), null, 0).feeds;
    assert.deepEqual([feed.id, feed.uses], [1, ['team', 'guild', 'tower']]);
  });

  it('tells which trades were made, and survives the disk', async () => {
    const all = accounts();
    const report = await analyzeOrg(all, lab().run, options);
    const after = JSON.parse(all[1].save);
    after.items = after.items.filter(({ id }: { id: number }) => id !== 11);
    assert.deepEqual([orgGone(report, 'p2', all[1].save), orgGone(report, 'p2', JSON.stringify(after)), orgGone(report, 'p3', '{}')], [[], ['p2 item:11'], []]);
    const kept = JSON.parse(JSON.stringify({ profileId: 'p1', reports: { items: null, heroes: report } }));
    assert.deepEqual(parseKeptOrg(kept), kept);
    assert.deepEqual([parseKeptOrg(null), parseKeptOrg({ profileId: 'p1', reports: { items: { moves: [] } } })], [null, null]);
  });
});
