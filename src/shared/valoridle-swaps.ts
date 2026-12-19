/** The changes of an analysis as buttons of the game itself, in the order they are pressed. */
export interface ValorAction {
  act?: 'partySwap' | 'equipTo' | 'eqRemove' | 'abilSet' | 'ptEq' | 'closeModal' | 'goStage' | 'goFront';
  /** A switch instead of a button. */
  chg?: 'auto';
  [key: string]: string | number | undefined;
}

interface Hero {
  id: number;
  ab: number[];
  eq: Record<string, number>;
  pt: string;
}

export interface ValorSetup {
  party: number[];
  heroes: Record<string, { ab?: number[]; eq?: Record<string, number>; pt?: string }>;
}

type Dict = Record<string, unknown>;
const dict = (value: unknown): Dict => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Dict) : {});
const ids = (value: unknown): number[] => (Array.isArray(value) ? value.map((id) => (Number.isSafeInteger(id) ? (id as number) : 0)) : []);
const wornOf = (value: unknown): Record<string, number> =>
  Object.fromEntries(Object.entries(dict(value)).filter(([slot, id]) => /^[a-z]+$/.test(slot) && Number.isSafeInteger(id) && (id as number) > 0)) as Record<string, number>;

function parse(text: string): Dict {
  try {
    return dict(JSON.parse(text));
  } catch {
    return {};
  }
}

function heroesOf(save: Dict): Map<number, Hero> {
  const list = Array.isArray(save.heroes) ? save.heroes.map(dict) : [];
  return new Map(list.map((hero) => [Number(hero.id), { id: Number(hero.id), ab: ids(hero.ab), eq: wornOf(hero.eq), pt: typeof hero.pt === 'string' ? hero.pt : '' }]));
}

/** The team the analysis tool chose, from its result file; null when the file has none. */
export function parseValorSetup(text: string): ValorSetup | null {
  const state = dict(parse(text).estado);
  const party = ids(state.party);
  if (party.length === 0) return null;
  const heroes: ValorSetup['heroes'] = {};
  for (const id of party.filter(Boolean)) {
    const hero = dict(dict(state.heroes)[String(id)]);
    heroes[id] = { ab: ids(hero.ab), eq: wornOf(hero.eq), ...(typeof hero.pt === 'string' && hero.pt ? { pt: hero.pt } : {}) };
  }
  return { party, heroes };
}

/** The setup of a save, to go back to: its team and every hero that a change could have touched. */
export function setupOfSave(saveText: string): ValorSetup | null {
  const save = parse(saveText);
  const heroes = heroesOf(save);
  return heroes.size > 0 ? { party: ids(save.party), heroes: Object.fromEntries([...heroes].map(([id, hero]) => [id, { ab: hero.ab, eq: hero.eq, pt: hero.pt }])) } : null;
}

/**
 * What is still different between the save and the wanted setup. Null when a hero or an item is gone
 * (sold or merged since the analysis): then nothing is pressed. `strict` also empties the slots that
 * should be empty, which only going back needs.
 */
export function valorActions(saveText: string, setup: ValorSetup, strict = false): ValorAction[] | null {
  const save = parse(saveText);
  const heroes = heroesOf(save);
  const items = new Set((Array.isArray(save.items) ? save.items : []).map((item) => Number(dict(item).id)));
  const pets = dict(save.pets);
  const party = ids(save.party);
  const actions: ValorAction[] = [];
  const wanted = Object.entries(setup.heroes);
  if (setup.party.some((id) => id && !heroes.has(id))) return null;
  if (wanted.some(([id, hero]) => (!heroes.has(Number(id)) && !strict) || Object.values(hero.eq ?? {}).some((item) => !items.has(item)))) return null;
  setup.party.forEach((id, slot) => {
    if (id && party[slot] !== id) actions.push({ act: 'partySwap', id, slot });
  });
  for (const [id, hero] of wanted) {
    const now = heroes.get(Number(id));
    if (!now) continue;
    for (const [slot, item] of Object.entries(hero.eq ?? {})) if (now.eq[slot] !== item) actions.push({ act: 'equipTo', id: item, h: Number(id) });
    if (strict) for (const slot of Object.keys(now.eq)) if (!hero.eq?.[slot]) actions.push({ act: 'eqRemove', h: Number(id), slot });
    const [first, second] = hero.ab ?? [];
    if (hero.ab?.length === 2 && first !== second && (now.ab[0] !== first || now.ab[1] !== second)) actions.push({ act: 'abilSet', id: Number(id), i: first, s: 0 }, { act: 'abilSet', id: Number(id), i: second, s: 1 });
    if (hero.pt && now.pt !== hero.pt && hero.pt in pets) actions.push({ act: 'ptEq', id: hero.pt, h: Number(id) });
  }
  return actions;
}

/** Stage to play, or null to go back to the frontier and move on by itself after each win. */
export function valorStageActions(stage: number | null): ValorAction[] {
  // With "Avançar sozinho" on, the first win would already take the team out of the chosen stage.
  return [{ chg: 'auto', on: stage === null ? 1 : 0 }, stage === null ? { act: 'goFront' } : { act: 'goStage', s: stage }];
}

export function isOnValorStage(saveText: string, stage: number | null): boolean {
  const prog = dict(parse(saveText).prog);
  return prog.auto === (stage === null) && (stage === null || prog.cur === stage);
}

/** Runs inside the page: presses one button (or switch) of the game, the same way its own screens do. */
export function pressValorAction(doc: Document, action: Record<string, string | number | undefined>): void {
  if (action.chg) {
    const toggle = doc.createElement('input');
    toggle.type = 'checkbox';
    toggle.style.display = 'none';
    toggle.dataset.chg = String(action.chg);
    toggle.checked = action.on === 1;
    doc.body.appendChild(toggle);
    toggle.dispatchEvent(new Event('change', { bubbles: true }));
    toggle.remove();
    return;
  }
  const button = doc.createElement('button');
  button.style.display = 'none';
  for (const [key, value] of Object.entries(action)) button.dataset[key] = String(value);
  doc.body.appendChild(button);
  button.click();
  button.remove();
}
