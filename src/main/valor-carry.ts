import { altKey, BLOCK, saveWithoutMoves } from '../shared/valor-alt';
import { carryReport, carryScore, carryTry, type ValorCarryOutside, type ValorCarryReport, type ValorCarryTry } from '../shared/valor-carry';
import { grownSave, guestTries, helpFile, helpHeld, helpHeroes, helpMoves, helpVip, setupByMark, withBack, withWhole, type ValorCarryHelp, type ValorHelpAccount, type ValorHelpSource } from '../shared/valor-help';
import { markOf } from '../shared/valor-trade';
import { parseValorSetup, saveFilled } from '../shared/valoridle-swaps';
import { EMPTY, type ValorLabRun } from './valor-full';

type Dict = Record<string, unknown>;
const dict = (value: unknown): Dict => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Dict) : {});
const list = (value: unknown): Dict[] => (Array.isArray(value) ? value.map(dict) : []);
const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

/** Less than half of what the whole account gets: there are two teams to look for, and the levels already say who carries. */
const FIGHTS = '10000';
/** The team an account that gave is left with: it only has to go on farming. */
const LEFT_LIMIT = ['--lutas', '8000', '--minutos', '6'];
/** Its heroes are chosen for what they will be after some days: the ones that take the place often start at level 1. */
const LEFT_MINUTES = 7 * 1440;

interface Options {
  args: string[];
  now?: () => number;
  stopped?: () => boolean;
  /** The account itself and the ones that send EXP to it. */
  help?: { main: ValorHelpSource; sources: readonly ValorHelpSource[] };
}

/**
 * "Passar XP". The simulator says who could give EXP to whom; for each way, a team is looked for at the levels everyone
 * would have; and the teams found fight the one of today, again at real levels. The answer has the plan and, in `text`, the
 * list of changes from the team of today, in the same form as the other analyses.
 */
export async function analyzeCarry(raw: string, run: ValorLabRun, options: Options): Promise<{ report: ValorCarryReport; text: string }> {
  // An empty place would make any plan look better than it is: everybody starts with what the account itself can fill.
  const save = saveFilled(raw);
  const filled = (source: ValorHelpSource): ValorHelpSource => ({ ...source, save: saveFilled(source.save) });
  const help = options.help && { main: filled(options.help.main), sources: options.help.sources.map(filled) };
  const plan = dict(JSON.parse(await run('carregador.js', ['--plano', ...(help ? ['--doadores', 'doadores'] : [])], { save, ...(help ? { doadores: helpFile(help.sources) } : {}) })));
  const tries: ValorCarryTry[] = [];
  const setups: string[] = [];
  for (const scenario of list(plan.cenarios)) {
    const candidates = Array.isArray(scenario.carrega) ? scenario.carrega.join() : '';
    const found = await run('triagem.js', ['--real', '--carrega', candidates, '--itens', 'todos', '--herois', 'todos', '--rapido', '--lutas', FIGHTS, ...options.args], { save: String(scenario.save) });
    const setup = parseValorSetup(found);
    const one = setup && carryTry(scenario, setup);
    if (!setup || !one) continue;
    tries.push(one);
    setups.push(JSON.stringify([setup]));
  }
  if (tries.length === 0) throw new Error('no team');
  for (const one of guestTries(save, tries, help?.sources ?? [])) {
    tries.push(one);
    setups.push(JSON.stringify([{ party: one.party, heroes: one.heroes }]));
  }
  // One that comes from another account is not in this one yet: it is put in the copy that fights.
  const coming = new Map(tries.flatMap(({ whole, guest }) => [whole, guest].flatMap((hero) => (hero ? [[num(hero.de), hero] as const] : []))));
  const wide = help ? withWhole(save, [...coming.values()], help.sources) : save;
  const times = tries.map(({ party, heroes, gives, alone }) => ({ party, heroes, passar: gives, ...(alone ? { sem: alone } : {}) }));
  const measured = await run('carregador.js', ['--medir', 'times'], { save: wide, times: JSON.stringify({ xpDia: plan.xpDia, times }) });
  const now = (options.now ?? Date.now)();
  const outside: ValorCarryOutside = (give) => {
    const found = help && helpHeroes(give, save, help.sources);
    return found ? { hero: found.hero, from: found.from.profileId, mark: markOf(found.hero), key: `${found.from.profileId} ${altKey('hero', found.hero.id)}`, back: found.back } : null;
  };
  const answer = carryReport(wide, tries, measured, now, outside);
  if (!answer) throw new Error('no plan');
  const text = await run('triagem.js', ['--itens', 'nada', '--herois', 'nada', '--times', 'times', '--sempre', '--rapido'], { save: wide, times: setups[answer.chosen] });
  if (!help) return { report: answer.report, text };
  // With a carrier of another account there is no "alone" to measure: the one of the other way counts.
  const all = list(dict(JSON.parse(measured)).times);
  const measuredAlone = all[answer.chosen].sozinha ?? all.find(({ sozinha }) => sozinha)?.sozinha;
  // Not measured is not zero: with zero the help would look like it did everything.
  // Its own team of today is always there too: alone it never does worse than that.
  const own = measuredAlone ? carryScore(measuredAlone) : null;
  const alone = own && own.xp < answer.report.same.xp ? answer.report.same : own;
  const { gives, whole, guest } = tries[answer.chosen];
  const travels = [whole, guest].flatMap((hero) => (hero ? [hero] : []));
  const found = await helpOf([...travels, ...gives], alone, help, run, now, options.stopped ?? (() => false));
  // It enters the team by the mark, after the trade: the button of the trades does it.
  if (travels.length > 0) found.trades.accounts[0].setup = setupByMark(wide, parseValorSetup(JSON.stringify({ estado: JSON.parse(setups[answer.chosen])[0] }))!);
  return { report: { ...answer.report, help: found }, text: travels.reduce((lines, { de }) => lines.replaceAll(`#${num(de)}`, `#${num(de) % BLOCK}`), text) };
}

/** The trades of the plan, and what each account that sends is left with. */
async function helpOf(gives: readonly Dict[], alone: ValorCarryHelp['alone'], { main, sources }: NonNullable<Options['help']>, run: ValorLabRun, now: number, stopped: () => boolean): Promise<ValorCarryHelp> {
  const moves = helpMoves(gives, main, sources);
  const accounts: ValorHelpAccount[] = [];
  const trades: ValorCarryHelp['trades'] = { finishedAt: now, moves, clear: true, accounts: [{ profileId: main.profileId }] };
  for (const source of sources) {
    const out = moves.filter(({ from }) => from === source.profileId);
    if (out.length === 0) continue;
    const account: ValorHelpAccount = { profileId: source.profileId, vip: helpVip(source.save, now), loss: null };
    const team: ValorCarryHelp['trades']['accounts'][number] = { profileId: source.profileId };
    accounts.push(account);
    trades.accounts.push(team);
    try {
      const whole = withBack(source.save, main.save, moves.filter(({ to }) => to === source.profileId));
      const base = dict(JSON.parse(await run('carregador.js', ['--medir', 'times'], { save: source.save, times: JSON.stringify({ xpDia: 0, times: [] }) })));
      const today = carryScore(base.hoje);
      const left = grownSave(saveWithoutMoves(whole, out), LEFT_MINUTES * num(today.xp));
      const setup = parseValorSetup(await run('triagem.js', ['--real', '--itens', 'todos', '--herois', 'todos', '--rapido', ...LEFT_LIMIT], { save: left }));
      if (!setup) continue;
      for (const hero of Object.values(setup.heroes)) hero.eq = { ...EMPTY, ...hero.eq };
      const seen = dict(JSON.parse(await run('carregador.js', ['--medir', 'times', '--sem-base'], { save: whole, times: JSON.stringify({ xpDia: null, times: [{ party: setup.party, heroes: setup.heroes, passar: [] }] }) })));
      const [after] = list(seen.times);
      account.loss = { today, after: carryScore(after.agora), same: carryScore(base.semana), week: carryScore(after.semana) };
      team.setup = setupByMark(whole, setup);
    } catch (error) {
      // The plan of the main account stands; the screen says this one was not measured.
      if (stopped()) throw error;
      console.error('[valoridle] what sending costs was not measured:', error instanceof Error ? error.message : error);
    }
  }
  return { trades, alone, mainVip: helpVip(main.save, now), accounts, held: helpHeld(sources, moves) };
}
