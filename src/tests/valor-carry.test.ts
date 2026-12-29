import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { saveFilled } from '../shared/valoridle-swaps';
import { analyzeCarry } from '../main/valor-carry';
import type { ValorLabRun } from '../main/valor-full';
import { carryReport, carryTry, type ValorCarryTry } from '../shared/valor-carry';
import { BLOCK } from '../shared/valor-alt';
import { guestTries, helpDonors, helpFile, helpHeld, helpHolds, helpMoves, parseKeptHelp, setupByMark, withBack, type ValorHelpSource } from '../shared/valor-help';
import { valorHeroName } from '../shared/valoridle-export';
import { parseValorSave, transferPlans } from '../shared/valoridle-actions';
import { runSim, simHero, simItem, simSave } from './fake-valor-game';

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Hero 6 is an equal of hero 1, stronger and new; hero 7 is an equal of hero 2, idle and full of EXP. */
const account = (change: Raw = {}): Raw => simSave({
  heroes: [simHero(6, 1, 5, { lv: 1 }), simHero(7, 2, 3, { lv: 90 }), simHero(8, 8, 4, { lv: 80 }), simHero(9, 3, 3, { lv: 70, lk: true }), simHero(10, 4, 4, { lv: 1 })],
  items: [simItem(20, 'mouse', 4, 50)],
}, { cons: { xp50: 1 }, gold: 1000, ...change });
const plan = (save: Raw, others?: Raw[]): Promise<Raw> =>
  runSim('carregador.js', ['--plano', ...(others ? ['--doadores', 'doadores'] : [])], { save: JSON.stringify(save), ...(others ? { doadores: helpFile(others.map((one, i) => ({ profileId: `p${i + 3}`, label: `Conta ${i + 3}`, save: JSON.stringify(one) }))) } : {}) });
const gives = (scenario: Raw, to: number): number[][] => scenario.passar[to].map((give: Raw) => [give.de, give.pct, give.ouro]);

describe('valoridle carry plan', () => {
  it('takes EXP only from who has an equal that stays, the biggest share for the biggest donor', async () => {
    const { cenarios } = await plan(account());
    const [idle, team] = cenarios;
    assert.equal(idle.id, 'parados');
    // 7 is idle and 2 stays; 8 has no equal, 9 is locked.
    for (const to of idle.carrega.filter((id: number) => id !== 7)) assert.deepEqual(gives(idle, to), [[7, 50, 0]]);
    // With who fights too: 4 has 10 in its place, and the second share is bought with gold.
    assert.equal(team.id, 'apoio');
    assert.deepEqual([...team.carrega].sort(), [1, 6, 8]);
    assert.deepEqual(gives(team, 8).map(([, percent, gold]) => [percent, gold]), [[50, 0], [30, 800]]);
    for (const [from] of gives(team, 8)) assert.ok([1, 4, 7].includes(from));
  });

  it('hands over a save with the donors gone, the EXP in place and a whole team with one owner for each piece', async () => {
    const { cenarios } = await plan(account());
    for (const scenario of cenarios) {
      const save = JSON.parse(scenario.save);
      const here = new Map<number, Raw>(save.heroes.map((hero: Raw) => [hero.id, hero]));
      assert.ok(save.party.every((id: number) => here.has(id)), JSON.stringify(save.party));
      assert.equal(new Set(save.party.map((id: number) => here.get(id)!.a)).size, 5);
      for (const item of save.items) if (item.eq) assert.equal(here.get(item.eq)?.eq[item.s], item.id);
      for (const hero of save.heroes) for (const [slot, id] of Object.entries(hero.eq)) if (id) assert.equal(save.items.find((item: Raw) => item.id === id && item.s === slot).eq, hero.id);
      const main = save.party.find((id: number) => scenario.carrega.includes(id));
      assert.ok(here.get(main)!.lv > 100);
    }
  });

  it('keeps five in the team when almost everyone is a DPS', async () => {
    const save = account();
    save.heroes = save.heroes.map((hero: Raw) => ({ ...hero, a: hero.id === 2 ? 8 : hero.a })).filter(({ id }: Raw) => id <= 5);
    const { cenarios } = await plan(save);
    assert.deepEqual([cenarios[0].carrega.length, JSON.parse(cenarios[0].save).party], [1, [1, 2, 3, 4, 5]]);
  });

  it('counts what was already bought today and the gold of the account', async () => {
    const none = await plan(account({ cons: {}, gold: 0 }));
    assert.deepEqual([none.cenarios.length, Object.values(none.cenarios[0].passar).flat()], [1, []]);
    const day = new Date(Date.now() - 3 * 36e5).toISOString().slice(0, 10);
    const { cenarios } = await plan(account({ cons: {}, gold: 5000, xpBuy: { d: day, xp30: 2 } }));
    for (const give of (Object.values(cenarios[0].passar) as Raw[][]).flat()) assert.deepEqual([give.pct, give.ouro], [20, 400]);
  });

  it('with the accounts below: the biggest donors come first, only for 30% or more, and an idle copy goes back in the place of one with no equal', async () => {
    const cert = (id: number): Raw => ({ c: { o: `m${id}` } });
    // Of this account, 16 is an idle copy of hero 5, and 6 one of hero 1 that may carry. Below: 1, 3 and 5 have no equal there, 2 has one, 4 is locked.
    const save = account({ cons: { xp50: 1 }, gold: 1600 });
    save.heroes = [...save.heroes, simHero(16, 5, 4, { lv: 1 })].map((hero: Raw) => ({ ...hero, ...cert(hero.id) }));
    const below = { party: [1], heroes: [simHero(1, 1, 4, { lv: 265, ...cert(101) }), simHero(5, 5, 4, { lv: 260, ...cert(105) }), simHero(2, 2, 4, { lv: 240, ...cert(102) }), simHero(12, 2, 4, { lv: 1, ...cert(112) }), simHero(3, 7, 4, { lv: 270, ...cert(103) }), simHero(4, 4, 4, { lv: 280, lk: true, ...cert(104) })], gbt: [2] };
    const { cenarios } = await plan(save, [below]);
    const own = await plan(save);
    assert.equal(own.cenarios[0].so, undefined);
    const to = cenarios[0].carrega.find((id: number) => id === 8) as number;
    const got = cenarios[0].passar[to].filter((give: Raw) => give.conta) as Raw[];
    assert.deepEqual(got.map(({ de, volta, tirar, conta }) => [de, volta, tirar, conta]), [[BLOCK + 5, 16, [], 1], [BLOCK + 2, 0, ['gbt'], 1]]);
    for (const give of got) assert.ok(give.pct >= 30);
    assert.deepEqual(cenarios[0].so[to], own.cenarios[0].passar[to]);
    const next = JSON.parse(cenarios[0].save);
    assert.ok(!next.heroes.some((hero: Raw) => hero.id === 16), 'the copy that goes back is not there to be chosen');
    assert.ok(next.heroes.some((hero: Raw) => hero.id === 6));
  });

  it('counts tomorrow what is only bought tomorrow, and what the account would get alone', async () => {
    const team = { party: [1, 2, 3, 4, 5], heroes: {} };
    const give = (dia: number): Raw => ({ de: BLOCK + 1, para: 1, xp: 5e7, dia });
    const times = [{ ...team, passar: [give(0)], sem: [] }, { ...team, passar: [give(1)], sem: [give(0)] }];
    const out = await runSim('carregador.js', ['--medir', 'times', '--sem-base'], { save: JSON.stringify(account()), times: JSON.stringify({ xpDia: 1000, times }) });
    assert.equal(out.hoje, undefined);
    const [today, tomorrow] = out.times;
    assert.ok(today.agora.parada.xp > tomorrow.agora.parada.xp);
    assert.equal(today.amanha.parada.xp, tomorrow.amanha.parada.xp);
    assert.ok(today.sozinha.parada.xp < today.semana.parada.xp);
    assert.equal(tomorrow.sozinha.parada.xp, tomorrow.semana.parada.xp);
  });

  it('fights at the real levels: the EXP given makes the team stronger', async () => {
    const save = account();
    const times = [{ party: [1, 2, 3, 4, 5], heroes: {}, passar: [] }, { party: [1, 2, 3, 4, 5], heroes: {}, passar: [{ de: 7, para: 1, xp: 5e7 }] }];
    const out = await runSim('carregador.js', ['--medir', 'times'], { save: JSON.stringify(save), times: JSON.stringify({ xpDia: 1000, times }) });
    assert.deepEqual([out.times[0].niveis[1], out.times[1].niveis[1], out.times[1].niveis[2]], [100, 600, 100]);
    assert.ok(out.times[1].agora.parada.xp > out.times[0].agora.parada.xp);
    assert.equal(out.times[0].agora.parada.xp, out.hoje.parada.xp);
  });
});

const score = (xp: number, boss: number): Raw => ({ parada: { xp, fase: 99 }, nova: { xp, fase: 99, fronteira: 120 }, chefes: [{ fase: 109, vit: boss >= 109 ? 1 : 0 }, { fase: 119, vit: boss >= 119 ? 1 : 0 }] });
const measured = (same: Raw, weeks: Raw[]): string => JSON.stringify({ hoje: score(100, 0), semana: same, times: weeks.map((week) => ({ agora: week, amanha: week, semana: week, niveis: { 1: 150 }, niveisSemana: { 1: 200 } })) });
const tried = (noTime: boolean): ValorCarryTry => ({ party: [1, 2, 3, 4, 5], heroes: {}, carrier: 1, gives: [{ de: 7, para: 1, pct: 50, ouro: 0, xp: 5, noTime, tirar: ['twt', 'x'], fica: 2 }] });

describe('valoridle carry answer', () => {
  const save = JSON.stringify(account());
  const pick = (same: Raw, weeks: Raw[]) => carryReport(save, [tried(false), tried(true)], measured(same, weeks), 1)!;

  it('spares the team unless consuming it stands out', () => {
    assert.equal(pick(score(100, 0), [score(150, 109), score(155, 109)]).chosen, 0);
    assert.equal(pick(score(100, 0), [score(150, 109), score(170, 109)]).chosen, 1);
    // One more boss for less EXP does not pay for heroes of the team; without spending any, it does.
    assert.equal(pick(score(100, 0), [score(150, 109), score(149, 119)]).chosen, 0);
    assert.equal(pick(score(150, 109), [score(149, 119), score(149, 119)]).report.pays, true);
  });

  it('says when the plan is no better than leaving the account as it is', () => {
    assert.equal(pick(score(150, 109), [score(151, 109), score(151, 109)]).report.pays, false);
    assert.equal(pick(score(100, 109), [score(151, 109), score(151, 109)]).report.pays, true);
  });

  it('names who gives, who stays and the teams to leave', () => {
    const { plan: found } = pick(score(100, 0), [score(150, 109), score(150, 109)]).report;
    assert.deepEqual([found.gives[0].leave, found.carrier.level, found.carrier.after, found.carrier.week, found.day.boss], [['twt'], 100, 150, 200, 109]);
    assert.match(found.gives[0].fromLabel, / Nv 90$/);
    assert.match(found.gives[0].stays, / Nv 100$/);
  });

  it('refuses a team that still counts on a hero that is consumed', () => {
    const scenario = { carrega: [1, 6], passar: { 1: [{ de: 7, para: 1 }], 6: [] } };
    assert.equal(carryTry(scenario, { party: [1, 7, 3], heroes: {} }), null);
    assert.equal(carryTry(scenario, { party: [6, 7, 3], heroes: {} })?.carrier, 6);
  });

  it('looks for one team per way and lists the changes of the one it chose', async () => {
    const calls: string[] = [];
    const run: ValorLabRun = async (entry, args, files) => {
      calls.push(`${entry} ${args[0]}`);
      if (args[0] === '--plano') return JSON.stringify({ xpDia: 1, cenarios: [false, true].map((team) => ({ id: String(team), carrega: [1], passar: { 1: tried(team).gives }, save: String(team) })) });
      if (args[0] === '--medir') return measured(score(100, 0), [score(150, 109), score(200, 109)]);
      if (args[0] === '--real') return JSON.stringify({ estado: { party: [1, 2, 3, 4, 5], heroes: { 1: { ab: [files.save === 'true' ? 2 : 0, 1], eq: {} } } } });
      return JSON.stringify({ passos: [JSON.parse(files.times)[0].heroes[1].ab] });
    };
    const { report, text } = await analyzeCarry(save, run, { args: [] });
    assert.deepEqual(calls, ['carregador.js --plano', 'triagem.js --real', 'triagem.js --real', 'carregador.js --medir', 'triagem.js --itens']);
    assert.deepEqual([JSON.parse(text).passos[0], report.plan.gives[0].inTeam, report.other?.gives[0].inTeam], [[2, 1], true, false]);
  });
});

describe('valoridle carry with the accounts below', () => {
  const mark = (hero: Raw): Raw => ({ ...hero, c: { o: `m${hero.id}` } });
  const main: ValorHelpSource = { profileId: 'p1', label: 'Conta 1', save: JSON.stringify({ ...account(), vipEnd: 9e15, heroes: account().heroes.map(mark) }) };
  const below: ValorHelpSource = { profileId: 'p3', label: 'Conta 3', save: JSON.stringify({ party: [21, 22], heroes: [{ ...simHero(21, 1, 4, { lv: 150 }), c: { o: 'm21' } }, { ...simHero(22, 2, 4), c: { o: 'm22' } }], items: [{ ...simItem(30, 'arma', 4, 60, { eq: 21 }), c: { o: 'm30' } }] }) };
  const far = { de: BLOCK + 21, para: 1, pct: 30, ouro: 800, xp: 9, noTime: false, tirar: ['gbt'], fica: 0, conta: 1, dia: 1, volta: 6 };

  it('the first two accounts receive and the others send; with only two, the second sends to the first', () => {
    const four = ['p1', 'p2', 'p3', 'p4'];
    assert.deepEqual(four.map((id) => helpDonors(four, id)), [['p3', 'p4'], ['p3', 'p4'], [], []]);
    assert.deepEqual([helpDonors(['p1', 'p2'], 'p1'), helpDonors(['p1', 'p2'], 'p2'), helpDonors(['p1'], 'p1'), helpDonors(four, 'x')], [['p2'], [], [], []]);
  });

  it('tells who goes and who comes back by the mark, and gives the account that sends its copy without pieces', () => {
    const moves = helpMoves([far, { ...tried(false).gives[0] }], main, [below]);
    assert.deepEqual(moves.map(({ id, mark: at, from, to, spare }) => [id, at, from, to, spare]), [[21, 'm21', 'p3', 'p1', false], [6, 'm6', 'p1', 'p3', false]]);
    const whole = JSON.parse(withBack(below.save, main.save, moves.filter(({ to }) => to === 'p3')));
    const copy = whole.heroes.at(-1);
    assert.deepEqual([copy.c.o, copy.eq, copy.id > BLOCK], ['m6', {}, true]);
    const setup = setupByMark(JSON.stringify(whole), { party: [copy.id, 22], heroes: { [copy.id]: { ab: [0, 1], eq: { arma: 30, mouse: 0 }, pt: '' } } } as never);
    assert.deepEqual([setup.party, setup.heroes['o:m6'].eq], [['o:m6', 'o:m22'], { arma: 'o:m30' }]);
    assert.deepEqual([main.save, below.save].map((save) => helpHolds({ trades: { moves, accounts: [] } as never }, save)), [[6], [21]]);
  });

  it('tries the support that is missing where the tank is: its own idle one first, then one idle in the others', () => {
    const at = (name: string): number => Array.from({ length: 40 }, (_, a) => valorHeroName(a)).indexOf(name);
    const [rey, thorum, koda, ellie, elyon, sera] = ['Rey', 'Thorum', 'Koda', 'Ellie', 'Elyon', 'Seraphine'].map(at);
    const team = [simHero(1, rey, 5), simHero(2, thorum, 5, { eq: { arma: 40 }, pt: 'p1' }), simHero(3, koda, 4), simHero(4, ellie, 4), simHero(5, elyon, 4)];
    const one: ValorCarryTry = { party: [1, 2, 3, 4, 5], heroes: { 2: { ab: [2, 0], eq: { arma: 41 } } }, gives: [], carrier: 1 };
    const save = (...more: Raw[]): string => JSON.stringify({ party: [1, 2, 3, 4, 5], heroes: [...team, ...more] });
    const other = (heroes: Raw[], party: number[] = []): ValorHelpSource => ({ profileId: 'p3', label: 'c', save: JSON.stringify({ party, heroes }) });
    const away = simHero(9, sera, 3, { lv: 1, c: { o: 'm9' } });
    const [guest] = guestTries(save(), [one], [other([away])]);
    assert.deepEqual([guest.party, guest.guest, guest.of], [[1, BLOCK + 9, 3, 4, 5], { de: BLOCK + 9, conta: 1, volta: 0 }, 0]);
    // The pieces of the plan and the pet of the tank, with the abilities of the support; the tank keeps nothing.
    assert.deepEqual(guest.heroes, { [BLOCK + 9]: { ab: [0, 1], eq: { arma: 41 }, pt: 'p1' } });
    const [own] = guestTries(save(simHero(8, sera, 4)), [one], [other([away])]);
    assert.deepEqual([own.party[1], own.guest], [8, undefined]);
    // Two accounts have it: the one that already trades in the plan saves a trade.
    const [along] = guestTries(save(), [{ ...one, gives: [{ de: 2 * BLOCK + 7, conta: 2 }] }], [other([away]), other([away])]);
    assert.equal(along.guest?.conta, 2);
    // In a team there, sealed, or already in this team: nothing to try.
    assert.deepEqual(guestTries(save(), [one], [other([away], [9])]), []);
    assert.deepEqual(guestTries(save(), [one], [other([{ ...away, vs: 'x' }])]), []);
    assert.deepEqual(guestTries(save(), [{ ...one, party: [1, 3, 4, 5] }], [other([away])]), []);
  });

  it('takes the team with the missing support only when the EXP is clearly above the noise', () => {
    const tries = (week: number): number => {
      return carryReport(JSON.stringify(account()), [tried(false), { ...tried(false), of: 0 }], measured(score(100, 0), [score(150, 109), score(week, 0)]), 1)!.chosen;
    };
    assert.deepEqual([tries(154), tries(156)], [0, 1]);
  });

  it('says what holds the strong ones that did not come', () => {
    const save = JSON.stringify({ party: [], heroes: [simHero(1, 1, 4, { lv: 194, vs: 'x' }), simHero(2, 2, 4, { lv: 198, lk: true }), simHero(3, 3, 4, { lv: 200 }), simHero(4, 4, 4, { lv: 150 }), simHero(5, 4, 5, { lv: 1 }), simHero(6, 5, 4, { lv: 211 }), simHero(7, 6, 4, { lv: 60 })] });
    const gone = helpHeld([{ ...below, save }], [{ id: 6, from: 'p3' } as never]);
    assert.deepEqual(gone.map(({ label, why }) => [/ Nv (\d+)$/.exec(label)![1], why]), [['200', 'only'], ['198', 'lock'], ['194', 'seal']]);
  });

  it('measures the week alone and what it costs to each account, and goes on when that one fails', async () => {
    for (const broken of [false, true]) {
      const run: ValorLabRun = async (entry, args, files) => {
        const theirs = files.save !== saveFilled(main.save) && !args.includes('--carrega');
        if (args[0] === '--plano') {
          assert.equal(JSON.parse(files.doadores)[0].id, BLOCK + 21);
          return JSON.stringify({ xpDia: 1, cenarios: [{ id: 'parados', carrega: [1], passar: { 1: [far] }, so: { 1: [] }, save: 'x' }] });
        }
        if (args[0] === '--real' && theirs) {
          if (broken) throw new Error('no');
          assert.deepEqual(JSON.parse(files.save).heroes.map((hero: Raw) => hero.c.o), ['m22', 'm6']);
          return JSON.stringify({ estado: { party: [22], heroes: { 22: { ab: [0, 1], eq: {} } } } });
        }
        if (args[0] === '--real') return JSON.stringify({ estado: { party: [1, 2, 3, 4, 5], heroes: { 1: { ab: [0, 1], eq: {} } } } });
        if (args[0] === '--medir' && theirs) return JSON.stringify(args.includes('--sem-base') ? { times: [{ agora: score(30, 0), semana: score(60, 0) }] } : { hoje: score(50, 0), semana: score(90, 0), times: [] });
        if (args[0] === '--medir') {
          assert.deepEqual(JSON.parse(files.times).times[0].sem, []);
          const [one] = JSON.parse(measured(score(100, 0), [score(200, 109)])).times;
          return JSON.stringify({ hoje: score(100, 0), semana: score(100, 0), times: [{ ...one, sozinha: score(150, 109) }] });
        }
        return JSON.stringify({ passos: [] });
      };
      const { report } = await analyzeCarry(main.save, run, { args: [], now: () => 5, help: { main, sources: [below] } });
      const [give] = report.plan.gives;
      assert.deepEqual([give.from, give.mark, give.key, give.day, give.leave], ['p3', 'm21', 'p3 hero:21', 1, ['gbt']]);
      assert.match(give.fromLabel, / Nv 150$/);
      assert.match(give.back, / Nv 1$/);
      const help = report.help!;
      assert.deepEqual([help.alone?.xp, help.mainVip, help.trades.accounts.map(({ profileId, setup }) => [profileId, Boolean(setup)])], [150, true, [['p1', false], ['p3', !broken]]]);
      const loss = help.accounts[0].loss;
      assert.deepEqual(loss && [loss.today.xp, loss.after.xp, loss.same.xp, loss.week.xp], broken ? null : [50, 30, 90, 60]);
      // Kept on disk for the second day of the transfers, and dropped when it is too old.
      const kept = JSON.parse(JSON.stringify({ p1: { carry: report, result: { steps: [], transfers: [], refine: [] } }, p2: { carry: null } }));
      assert.deepEqual([[...parseKeptHelp(kept, 6).keys()], [...parseKeptHelp(kept, 9e9).keys()], [...parseKeptHelp(null, 6)]], [['p1'], [], []]);
    }
  });
});

describe('valoridle transfer of a plan', () => {
  it('finds by its mark who came in a trade, even when it is held for this', () => {
    const save = parseValorSave(JSON.stringify({ party: [], heroes: [{ id: 501, a: 0, r: 2, lv: 50, eq: {}, c: { o: 'm21' } }, { id: 3, a: 2, r: 4, lv: 1, eq: {} }], items: [], cons: { xp30: 1 } }))!;
    const pair = { fromHeroId: BLOCK + 21, toHeroId: 3, percent: 30, mark: 'm21' };
    const [here] = transferPlans(save, [pair], new Set([501]));
    assert.deepEqual([here.fromHeroId, here.mark, here.blocked], [501, 'm21', null]);
    assert.equal(transferPlans(save, [{ ...pair, mark: 'm22' }])[0].blocked, 'gone');
    assert.equal(transferPlans(save, [{ fromHeroId: 501, toHeroId: 3, percent: 30 }], new Set([501]))[0].blocked, 'wanted');
  });

  it('uses the share that was confirmed, never a better one of the bag', () => {
    const save = parseValorSave(JSON.stringify({ party: [], heroes: [{ id: 1, a: 0, r: 2, lv: 50, eq: {} }, { id: 2, a: 1, r: 2, lv: 40, eq: {} }, { id: 3, a: 2, r: 4, lv: 1, eq: {} }], items: [], cons: { xp20: 1, xp50: 1 } }))!;
    const [small] = transferPlans(save, [{ fromHeroId: 2, toHeroId: 3, percent: 20 }]);
    assert.deepEqual([small.kind, small.percent, small.blocked], ['xp20', 20, null]);
    const [missing] = transferPlans(save, [{ fromHeroId: 2, toHeroId: 3, percent: 30 }]);
    assert.deepEqual([missing.percent, missing.blocked], [30, 'no-item']);
    assert.deepEqual(transferPlans(save, [{ fromHeroId: 2, toHeroId: 3, percent: 20 }, { fromHeroId: 1, toHeroId: 3, percent: 50 }]).map(({ kind, blocked }) => [kind, blocked]), [['xp50', null], ['xp20', null]]);
  });
});
