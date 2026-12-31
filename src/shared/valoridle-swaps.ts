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
    | 'openAllVip'
    | 'etrOpen'
    | 'ptHatch'
    | 'ptInc'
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
    /** The game's own "Tirar de todas as equipes". */
    | 'heroFree'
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
  /** Out on an expedition: the game empties the place it is put in. */
  away: boolean;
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
  return new Map(list.map((hero) => [Number(hero.id), { id: Number(hero.id), ab: ids(hero.ab), eq: wornOf(hero.eq), pt: typeof hero.pt === 'string' ? hero.pt : '', away: Boolean(hero.ex) }]));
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

/** The places of a piece, in the order the game draws them. */
export const VALOR_SLOTS = ['arma', 'habilidade', 'mouse', 'mousepad', 'teclado', 'idolo'] as const;

/** Every place of the map team without a piece. Who is away (expedition) does not count. */
export function emptySlots(save: Record<string, unknown>): Array<{ heroId: number; slot: string }> {
  const [heroes, items] = [heroesOf(save), new Set((Array.isArray(save.items) ? save.items : []).map((item) => Number(dict(item).id)))];
  return ids(save.party).flatMap((heroId) => {
    const hero = heroes.get(heroId);
    return !hero || hero.away ? [] : VALOR_SLOTS.filter((slot) => !items.has(hero.eq[slot])).map((slot) => ({ heroId, slot }));
  });
}

/**
 * The team as it is, with the best idle piece in each empty place: what the person would do by hand before anything
 * else. Nobody loses a piece. Null when there is nothing to fill, or nothing to fill it with.
 */
export function fillGaps(saveText: string): ValorSetup | null {
  const save = parse(saveText);
  const items = (Array.isArray(save.items) ? save.items : []).map(dict);
  const worn = new Set([...heroesOf(save).values()].flatMap(({ eq }) => Object.values(eq)));
  const heroes: ValorSetup['heroes'] = {};
  for (const { heroId, slot } of emptySlots(save)) {
    const [best] = items.filter((item) => item.s === slot && !worn.has(Number(item.id))).sort((a, b) => Number(b.r) - Number(a.r) || (Number(b.rf) || 0) - (Number(a.rf) || 0));
    if (!best) continue;
    worn.add(Number(best.id));
    heroes[heroId] = { eq: { ...heroes[heroId]?.eq, [slot]: Number(best.id) } };
  }
  return Object.keys(heroes).length > 0 ? { party: ids(save.party), heroes } : null;
}

/** The save with those places filled, to compare teams from there: a gap would make any change look better than it is. */
export const saveFilled = (saveText: string): string => {
  const setup = fillGaps(saveText);
  return (setup && saveWithSetup(saveText, setup)) ?? saveText;
};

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
 * (sold or merged since the analysis), or a hero is out on an expedition: then nothing is pressed. `strict` also empties the slots that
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
  if (setup.party.some((id) => id && (!heroes.has(id) || heroes.get(id)!.away))) return null;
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

/**
 * With part of the pieces still to arrive, a piece taken from another hero of the team would leave that
 * place empty: when nothing else came for it, the two heroes trade pieces instead. A piece in `due`, still
 * to leave this account, stays on until it does or until the one of the plan arrives.
 */
export function keepDressed(saveText: string, setup: ValorSetup, due: ReadonlySet<number> = new Set()): ValorSetup {
  const heroes = heroesOf(parse(saveText));
  const team = setup.party.filter((id) => id && heroes.has(id));
  const wanted = new Map(team.map((id) => [id, { ...setup.heroes[id]?.eq } as Record<string, number>]));
  const taker = (item: number): number | undefined => team.find((id) => Object.values(wanted.get(id)!).includes(item));
  for (const id of team) for (const [slot, piece] of Object.entries(heroes.get(id)!.eq)) if (due.has(piece) && !wanted.get(id)![slot]) wanted.get(id)![slot] = piece;
  for (const id of team) {
    for (const [slot, piece] of Object.entries(heroes.get(id)!.eq)) {
      if (!piece || wanted.get(id)![slot]) continue;
      let left = piece;
      const passed = new Set<number>();
      for (let by = taker(piece); by !== undefined && !passed.has(by); by = taker(left)) {
        passed.add(by);
        const theirs = heroes.get(by)!.eq[slot];
        if (!theirs) {
          delete wanted.get(by)![slot];
          break;
        }
        left = theirs;
      }
      if (left !== piece) wanted.get(id)![slot] = left;
    }
  }
  // Who the plan does not know keeps its pet.
  const pets = new Set(team.filter((id) => !setup.heroes[id]).map((id) => heroes.get(id)!.pt));
  return {
    party: setup.party,
    heroes: Object.fromEntries(team.map((id) => {
      const { pt, ...rest } = setup.heroes[id] ?? {};
      return [id, { ...rest, eq: wanted.get(id)!, ...(pt && !pets.has(pt) ? { pt } : {}) }];
    })),
  };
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

/** A click that spends or consumes, with everything it may take. */
export type ValorSpend =
  | { kind: 'fuse'; what: 'item' | 'hero' | 'pet'; rarity: number; /** Four, or with `all` everything that may go. */ ids: ReadonlyArray<number | string>; all: boolean }
  | { kind: 'refine'; id: number; /** The one it is at now. */ level: number }
  /** Destroys the piece; `fragments` is what the screen has to say that comes back. */
  | { kind: 'extract'; id: number; level: number; fragments: number }
  | { kind: 'transfer'; from: number; to: number; item: string }
  /** Every chest, with the game's own button (VIP). */
  | { kind: 'chests' }
  /** Common eggs, as many as one click opens; a rare one that hatched; or a stored rare one into a free incubator. */
  | { kind: 'eggs'; what: 'common' | 'ready' | 'waiting' };
/** 'done' was pressed. In every other answer nothing was: 'busy' the Forge still works on another one, 'other' it does not show what was confirmed. */
export type ValorSpent = 'done' | 'busy' | 'other' | 'person' | 'late';

/**
 * Runs inside the page: chooses, looks at what the Forge shows and only then presses the button that spends,
 * all in one script. The Forge has a single choice for everybody, that the person's click and a reload also
 * change; between two scripts there is time for that. Needs the other two functions beside it.
 */
export function spendInPage(
  doc: Document,
  order: ValorSpend,
  until: number,
  press: (doc: Document, action: Record<string, string | number | undefined>) => void,
  look: (doc: Document) => { needs: string | null },
): ValorSpent {
  // The page was frozen and the hub already said it failed.
  if (Date.now() > until) return 'late';
  if (look(doc).needs) return 'person';
  const shown = (selector: string): string[] => Array.from(doc.querySelectorAll<HTMLElement>(`#panel ${selector}`)).map(({ dataset }) => dataset.id ?? dataset.v ?? '');
  const only = (selector: string, value: number | string): boolean => shown(selector).join() === String(value);
  const button = (act: string): HTMLButtonElement | null => doc.querySelector<HTMLButtonElement>(`#panel [data-act="${act}"]:not([data-same])`);
  let last: Record<string, string | number>;
  if (order.kind === 'transfer') {
    last = { act: 'xferDo', id: order.to, src: order.from, k: order.item, sure: 1 };
  } else if (order.kind === 'chests') {
    press(doc, { act: 'tab', tab: 'baus' });
    last = { act: 'openAllVip' };
    const go = button('openAllVip');
    // Without VIP the game shows it locked.
    if (!go || !go.classList.contains('on')) return 'other';
    if (go.disabled) return 'busy';
  } else if (order.kind === 'eggs') {
    press(doc, { act: 'tab', tab: 'pets' });
    const act = { common: 'etrOpen', ready: 'ptHatch', waiting: 'ptInc' }[order.what];
    // The last of the two buttons of the common ones is the one that opens the most.
    const go = Array.from(doc.querySelectorAll<HTMLButtonElement>(`#panel [data-act="${act}"]`)).pop();
    if (!go) return 'other';
    if (go.disabled) return 'busy';
    last = { act, ...(go.dataset.n ? { n: go.dataset.n } : {}), ...(go.dataset.i ? { i: go.dataset.i } : {}) };
  } else if (order.kind === 'extract') {
    // `fgGo` also takes away the filter by slot.
    for (const step of [{ act: 'fgGo', id: order.id }, { act: 'fgTab', v: 'extrair' }, { act: 'fgSel', id: order.id }]) press(doc, step);
    last = { act: 'fgExtract' };
    const go = button('fgExtract');
    if (!go || !only('[data-act="fgTab"].on', 'extrair') || !only('[data-act="fgSel"].on', order.id)) return 'other';
    if (go.disabled) return 'busy';
    const said = (selector: string): string => doc.querySelector(`#panel .fg-side ${selector}`)?.textContent ?? '';
    // Put on a hero meanwhile, refined again, or worth something else: not what was confirmed.
    if (/equipado/i.test(said('.fg-danger')) || (/\+(\d+)\s*$/.exec(said('h3').trim())?.[1] ?? '0') !== String(order.level)) return 'other';
    if (order.fragments < 1000 && said('.fg-cost b').trim() !== `+${order.fragments}`) return 'other';
  } else if (order.kind === 'refine') {
    press(doc, { act: 'fgGo', id: order.id });
    last = { act: 'fgRefine' };
    const go = button('fgRefine');
    if (!go || !only('[data-act="fgSel"].on', order.id)) return 'other';
    if (go.disabled) return 'busy';
    if (/\+(\d+)\s*$/.exec(go.textContent ?? '')?.[1] !== String(order.level + 1)) return 'other';
  } else {
    const [pick, one, all] = order.what === 'pet' ? ['fgPetPick', 'fgPetFuse', 'fgPetFuseAll'] : ['fgPick', 'fgFuse', 'fgFuseAll'];
    const steps = [{ act: 'tab', tab: 'forja' }, { act: 'fgTab', v: 'combinar' }, { act: 'fgKind', v: order.what }, { act: 'fgR', v: order.rarity }];
    for (const step of steps) press(doc, step);
    if (!order.all) for (const id of order.ids) press(doc, { act: pick, id });
    last = { act: order.all ? all : one };
    const may = new Set(order.ids.map(String));
    const going = shown(order.all ? '.fg-grid.wide [data-id]' : '.fg-pick [data-id]');
    if (!only('[data-act="fgKind"].on', order.what) || !only('[data-act="fgR"].on', order.rarity)) return 'other';
    if (going.length < 4 || (!order.all && going.length > 4) || new Set(going).size !== going.length || !going.every((id) => may.has(id))) return 'other';
    const go = button(last.act as string);
    if (!go) return 'other';
    if (go.disabled) return 'busy';
  }
  press(doc, last);
  press(doc, { act: 'closeModal' });
  return 'done';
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
