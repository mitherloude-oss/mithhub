/** The changes of an analysis as buttons of the game itself, in the order they are pressed. */
export interface ValorAction {
  act?:
    | 'partySwap'
    | 'equipTo'
    | 'eqRemove'
    | 'abilSet'
    | 'ptEq'
    | 'ptUneq'
    | 'closeModal'
    | 'goStage'
    | 'goFront'
    | 'tab'
    | 'fgGo'
    | 'fgRefine'
    | 'fgTab'
    | 'fgKind'
    | 'fgR'
    | 'fgPick'
    | 'fgFill'
    | 'fgFuse'
    | 'fgFuseAll'
    | 'fgAllSkip'
    | 'fgPetPick'
    | 'fgPetFuse'
    | 'fgPetFuseAll'
    /** Not a button: the animation of a pet, that waits for a touch to leave the screen. */
    | 'petStage'
    | 'xferDo';
  /** A switch instead of a button. */
  chg?: 'auto' | 'fps60';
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

/** The save as it would be with this setup on, to analyze again from there. Null when it is not a whole save. */
export function saveWithSetup(saveText: string, setup: ValorSetup): string | null {
  const save = parse(saveText);
  const heroes = new Map((Array.isArray(save.heroes) ? save.heroes : []).map((hero) => [Number(dict(hero).id), dict(hero)]));
  const items = new Map((Array.isArray(save.items) ? save.items : []).map((item) => [Number(dict(item).id), dict(item)]));
  if (heroes.size === 0) return null;
  const wanted = Object.entries(setup.heroes).filter(([id]) => heroes.has(Number(id)));
  const pieces = new Set(wanted.flatMap(([, hero]) => Object.values(hero.eq ?? {}).filter((id) => items.has(id))));
  const pets = new Set(wanted.flatMap(([, hero]) => (hero.pt ? [hero.pt] : [])));
  // First everything that moves leaves its owner, then each one takes its own.
  for (const hero of heroes.values()) {
    hero.eq = Object.fromEntries(Object.entries(wornOf(hero.eq)).filter(([, id]) => !pieces.has(id)));
    if (typeof hero.pt === 'string' && pets.has(hero.pt)) hero.pt = '';
  }
  for (const [id, { ab, eq, pt }] of wanted) {
    const hero = heroes.get(Number(id))!;
    if (ab?.length === 2) hero.ab = ab.slice();
    if (pt !== undefined) hero.pt = pt;
    hero.eq = { ...wornOf(hero.eq), ...Object.fromEntries(Object.entries(eq ?? {}).filter(([, item]) => items.has(item))) };
  }
  for (const item of items.values()) item.eq = 0;
  for (const [id, hero] of heroes) for (const item of Object.values(wornOf(hero.eq))) if (items.has(item)) items.get(item)!.eq = id;
  save.party = setup.party.slice();
  return JSON.stringify(save);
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
  const petsWanted = new Set(wanted.map(([, hero]) => hero.pt));
  if (!strict && wanted.some(([, hero]) => hero.pt && !(hero.pt in pets))) return null;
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
    if (strict && !hero.pt && now.pt && !petsWanted.has(now.pt)) actions.push({ act: 'ptUneq', id: now.pt });
  }
  return actions;
}

/** What of the analysis to put on. 'refine' swaps nothing: the Forge has its own buttons. */
export const VALOR_PARTS = ['all', 'gear', 'items', 'heroes', 'skills', 'refine'] as const;
export type ValorPart = (typeof VALOR_PARTS)[number];

/**
 * The part of the analysis that was chosen, as a setup for `valorActions`. Who stays out of the part
 * stays as it is in the save. Null when the save is not whole.
 *
 * - items: pieces and pets of the heroes already in the team; nobody enters or leaves.
 * - heroes: who enters takes the place, the pieces and the pet of who leaves, and uses the skills the
 *   analysis tested with it. The others do not change.
 * - skills: only the skills of the heroes already in the team.
 * - gear: heroes and items together, without touching the skills of who was already in the team.
 */
export function filterValorSetup(saveText: string, setup: ValorSetup, part: ValorPart): ValorSetup | null {
  if (part === 'all') return setup;
  const save = parse(saveText);
  const heroes = heroesOf(save);
  const party = ids(save.party);
  if (heroes.size === 0 || party.length === 0) return null;
  if (part === 'refine') return { party, heroes: {} };
  const wanted = Object.entries(setup.heroes);
  const here = new Set(party.filter(Boolean));
  const pick = (hero: ValorSetup['heroes'][string], keys: Array<'ab' | 'eq' | 'pt'>): ValorSetup['heroes'][string] => Object.fromEntries(keys.filter((key) => hero[key] !== undefined).map((key) => [key, hero[key]]));
  switch (part) {
    case 'items':
      return { party, heroes: Object.fromEntries(wanted.filter(([id]) => here.has(Number(id))).map(([id, hero]) => [id, pick(hero, ['eq', 'pt'])])) };
    case 'skills':
      return { party, heroes: Object.fromEntries(wanted.filter(([id]) => here.has(Number(id))).map(([id, hero]) => [id, pick(hero, ['ab'])])) };
    case 'gear':
      return { party: setup.party, heroes: Object.fromEntries(wanted.map(([id, hero]) => [id, here.has(Number(id)) ? pick(hero, ['eq', 'pt']) : hero])) };
    default: {
      const entering = setup.party.filter((id) => id && !here.has(id));
      const leaving = party.filter((id) => id && !setup.party.includes(id));
      return {
        party: setup.party,
        heroes: Object.fromEntries(
          entering.map((id) => {
            // The place decides who passes the pieces on; when both moved around, whoever is left does.
            const at = leaving.indexOf(party[setup.party.indexOf(id)]);
            const out = heroes.get(leaving.splice(at >= 0 ? at : 0, 1)[0]);
            return [id, { ...pick(setup.heroes[id] ?? {}, ['ab']), ...(out && Object.keys(out.eq).length > 0 ? { eq: out.eq } : {}), ...(out?.pt ? { pt: out.pt } : {}) }];
          }),
        ),
      };
    }
  }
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
  if (action.act === 'petStage') {
    for (const stage of Array.from(doc.querySelectorAll<HTMLElement>('.fu-stage.ph'))) stage.click();
    return;
  }
  const button = doc.createElement('button');
  button.style.display = 'none';
  for (const [key, value] of Object.entries(action)) button.dataset[key] = String(value);
  doc.body.appendChild(button);
  button.click();
  button.remove();
}
