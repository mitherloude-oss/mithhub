import { valorHeroName, valorPetText } from '../shared/valoridle-export';
import { parseValorSetup, saveWithSetup, setupOfSave, type ValorSetup } from '../shared/valoridle-swaps';

/** Runs one of the simulator's tools over a save and gives back its text. */
export type ValorLabRun = (entry: 'triagem.js' | 'pets.js', args: string[], files: Record<string, string>) => Promise<string>;

/** Searches in one analysis; past this time no other one starts, or a slow PC would take an hour. */
const MAX_PASSES = 3;
const NEW_PASS_MS = 15 * 60_000;

type Dict = Record<string, unknown>;
const dict = (value: unknown): Dict => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Dict) : {});
const list = (value: unknown): Dict[] => (Array.isArray(value) ? value.map(dict) : []);

/** Every place of a hero, empty. A place that ended empty is said as empty: left out, the fights would put back the piece it has today. */
export const EMPTY = { arma: 0, habilidade: 0, mouse: 0, mousepad: 0, teclado: 0, idolo: 0 };

/** The team of a save, with the empty places told. */
function teamOf(save: string): ValorSetup {
  const all = setupOfSave(save);
  if (!all) throw new Error('save not whole');
  return { party: all.party, heroes: Object.fromEntries(all.party.filter(Boolean).map((id) => [id, { ...all.heroes[id], eq: { ...EMPTY, ...all.heroes[id]?.eq } }])) };
}
/** The team as one text, to tell whether anything changed. */
function keyOf(save: string): string {
  const { party, heroes } = teamOf(save);
  return JSON.stringify(party.map((id) => [id, heroes[id]?.ab, Object.entries(heroes[id]?.eq ?? {}).sort(), heroes[id]?.pt]));
}

/** The pets of one goal over the team of the save; `fills` when it only gives a pet to who had none. */
function petTeam(save: string, value: unknown): { team: ValorSetup; fills: boolean } | null {
  const plan = dict(value);
  const rows = list(plan.pets);
  if (!rows.some((row) => row.de !== row.para)) return null;
  const team = teamOf(save);
  for (const row of rows) {
    const hero = team.heroes[String(row.heroi)];
    if (hero) hero.pt = typeof row.para === 'string' ? row.para : '';
  }
  return { team, fills: plan.encheu === 1 };
}

/** One line for each hero whose pet is not the one its place has today. */
function petSteps(before: string, after: string): string[] {
  const was = teamOf(before);
  const now = teamOf(after);
  const save = dict(JSON.parse(before));
  const pets = dict(save.pets);
  const names = new Map(list(save.heroes).map((hero) => [Number(hero.id), valorHeroName(hero.a)]));
  return now.party.flatMap((id, at) => {
    const pet = now.heroes[id]?.pt ?? '';
    const old = (was.heroes[id] ?? was.heroes[was.party[at]])?.pt ?? '';
    return pet && pet !== old ? [`${names.get(id) ?? id} · Pet: ${old ? `sai ${valorPetText(pets[old])}, ` : ''}entra ${valorPetText(pets[pet])}`] : [];
  });
}

/**
 * Heroes, skills, items and pets in one list. Each search starts from the team the one before chose,
 * with the pets already on it, until one of them changes nothing: whoever applies the list and asks
 * again starts exactly there, and gets no new changes unless the account changed.
 */
export async function analyzeWholeAccount(save: string, run: ValorLabRun, options: { args: string[]; memory: string; stopped: () => boolean; now?: () => number }): Promise<{ text: string; memory: string | null }> {
  const clock = options.now ?? Date.now;
  const begin = clock();
  const hasPets = Object.keys(dict(dict(JSON.parse(save)).pets)).length > 0;
  let team = save;
  let last: Dict | null = null;
  let memory: string | null = null;
  let settled = false;
  let petsSeenOn = '';
  for (let pass = 1; pass <= MAX_PASSES && (pass === 1 || clock() - begin < NEW_PASS_MS); pass += 1) {
    try {
      const from = keyOf(team);
      const text = await run('triagem.js', [...options.args, '--memoria', 'memoria'], { save: team, memoria: memory ?? options.memory });
      const answer = dict(JSON.parse(text));
      if (typeof answer.memoria === 'string') memory = answer.memoria;
      delete answer.memoria;
      last = answer;
      const chosen = parseValorSetup(text);
      if (chosen) team = saveWithSetup(team, chosen) ?? team;
      if (hasPets && keyOf(team) !== petsSeenOn) team = await withBestPets(team, run);
      petsSeenOn = keyOf(team);
      if (petsSeenOn === from) {
        settled = true;
        break;
      }
    } catch (error) {
      // What was already found is worth more than an error, unless the person asked to stop.
      if (!last || options.stopped()) throw error;
      console.error('[valoridle] whole analysis cut short:', error instanceof Error ? error.message : error);
      break;
    }
  }
  if (!last) throw new Error('no result');
  if (keyOf(team) === keyOf(save)) return { text: JSON.stringify({ ...last, passos: [], refino: [], duelos: [], convergiu: settled }), memory };
  // The numbers and the list are of the last team against the one of today, in the same fights.
  const report = dict(JSON.parse(await run('triagem.js', ['--itens', 'nada', '--herois', 'nada', '--times', 'times', '--sempre'], { save, times: JSON.stringify([teamOf(team)]) })));
  const { fora, explica, paradas, caros, cortes, ranking } = last;
  const steps = Array.isArray(report.passos) ? report.passos : [];
  return { text: JSON.stringify({ ...report, passos: [...steps, ...petSteps(save, team)], fora, explica, paradas, caros, cortes, ranking, convergiu: settled }), memory };
}

/** The pets for XP and the ones for the boss fight each other and the ones of today; the best stays. */
async function withBestPets(save: string, run: ValorLabRun): Promise<string> {
  const plans = dict(JSON.parse(await run('pets.js', [], { save })));
  const options = [petTeam(save, plans.xp), petTeam(save, plans.chefe)].filter((one) => one !== null);
  const rivals = options.filter((one) => !one.fills);
  if (rivals.length > 0) {
    const judged = parseValorSetup(await run('triagem.js', ['--itens', 'nada', '--herois', 'nada', '--times', 'times'], { save, times: JSON.stringify(rivals.map((one) => one.team)) }));
    const best = judged && saveWithSetup(save, judged);
    if (best && keyOf(best) !== keyOf(save)) return best;
  }
  // Nobody better: who has no pet still takes a free one.
  const fill = options.find((one) => one.fills);
  return (fill && saveWithSetup(save, fill.team)) ?? save;
}
