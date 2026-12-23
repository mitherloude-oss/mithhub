import { L } from './messages';
import type { AccountGoal } from './types';
import { huntFight, rankHunts, summarizeHunts, xpOfLevel, type BestHuntReport, type HuntSummary, type HuntFighter, type HuntInfo, type HuntPace, type SpeciesTable, type TypeChart } from './pokeidle-hunts';

/**
 * Read-only summary of PokeIdle panels that are already open in the hub.
 *
 * Nothing is sent to the game: totals come from the hunt session the page itself keeps in
 * localStorage (`sessao-hunt:<nick>`), and character data from WebSocket frames the hub already
 * observes passively.
 */

export const POKEIDLE_SESSION_KEY_PREFIX = 'sessao-hunt:';
/** Display preference of the game ("ULTRA Economia"); only read, never written. */
/** The game's login screen, shown only when there is no login. */
export const POKEIDLE_LOGIN_SELECTOR = '#portal:not(.hidden) #login:not(.hidden)';
/** The page waits for a person: the human check, the account open in another place, or the login. */
export const POKEIDLE_WAITS_SELECTOR = `#desafio-humano, #sessao-tomada:not(.hidden), ${POKEIDLE_LOGIN_SELECTOR}`;
export const POKEIDLE_ULTRA_KEY = 'cfg-ultra';

/** No battle activity for this long means the team is not hunting any more. */
export const POKEIDLE_QUIET_MS = 60_000;

/** Same floor the game uses so the first seconds do not produce absurd hourly rates. */
const MIN_RATE_MS = 60_000;

export type PokeIdleStatus = 'hunting' | 'stopped' | 'city' | 'waiting';

export type PokeIdleDropId =
  | 'bossTokens'
  | 'fragChave'
  | 'fragShiny'
  | 'fragBicicleta'
  | 'ossoSacrificio'
  | 'fragMega'
  | 'fragMegaShiny'
  | 'tmPeca'
  | 'tmPecaAoe'
  | 'ticketMistico'
  | 'ticketSafari'
  | 'fragOvoShiny';

export const POKEIDLE_DROP_IDS: readonly PokeIdleDropId[] = [
  'bossTokens',
  'fragChave',
  'fragShiny',
  'fragBicicleta',
  'ossoSacrificio',
  'fragMega',
  'fragMegaShiny',
  'tmPeca',
  'tmPecaAoe',
  'ticketMistico',
  'ticketSafari',
  'fragOvoShiny',
];

export interface PokeIdleSessionTotals {
  durationMs: number;
  /** What the session used up, as the game counts it: item id -> quantity. */
  spent: Record<PokeIdleSupplyKind, Record<string, number>>;
  /** Gold minus what the used items cost; null when an item's price is unknown. */
  profitPerHour: number | null;
  trainerXp: number;
  pokemonXp: number;
  gold: number;
  kills: number;
  killsPerHour: number;
  xpPerKill: number;
  captures: number;
  shiniesSeen: number;
  shiniesCaught: number;
  trainerXpPerHour: number;
  pokemonXpPerHour: number;
  goldPerHour: number;
  drops: Array<{ id: PokeIdleDropId; count: number }>;
}

export type PokeIdleSupplyKind = 'ball' | 'potion' | 'revive';

export interface PokeIdleSupply {
  id: number;
  kind: PokeIdleSupplyKind;
  name: string;
  count: number;
  /** Chosen in the game's own automation. */
  selected: boolean;
}

/**
 * Item names and NPC prices as the game shows them; its welcome message may add more (event potions)
 * and its prices win. Prices come from the game's items.json, except Max Revive: the file says 2,500
 * but the game charges 5,000.
 */
const KNOWN_ITEMS: ReadonlyArray<readonly [id: number, kind: PokeIdleSupplyKind, name: string, price: number]> = [
  [200, 'potion', 'Small Potion', 50],
  [201, 'potion', 'Great Potion', 150],
  [202, 'potion', 'Ultra Potion', 400],
  [203, 'potion', 'Hyper Potion', 800],
  [204, 'potion', 'Ultimate Potion', 1500],
  [205, 'revive', 'Revive', 600],
  [206, 'revive', 'Max Revive', 5000],
];

export interface PokeIdleSupplyUse {
  /** Sum of the items chosen in the game's automation. */
  stock: number;
  selected: boolean;
  perHour: number;
  /** Only while hunting, after 10 minutes of session with something used; 0 when the stock is gone. */
  hoursLeft: number | null;
}

export interface PokeIdleProfileSummary {
  profileId: string;
  status: PokeIdleStatus;
  /** The page shows no account after a minute: someone has to log in. */
  signedOut: boolean;
  /** When the last battle activity was seen; null until something is observed. */
  lastActivityAt: number | null;
  nick: string | null;
  level: number | null;
  levelPercent: number | null;
  huntName: string | null;
  /** The game's id of the hunt, only while in a normal hunt (not Boss, Torre, Safari, Místico or city). */
  huntSlug: string | null;
  /** In Boss, Torre, Safari or Místico. */
  inSpecialPlace: boolean;
  /** Inside the player's house, where the game has no way to leave for a hunt. */
  inHouse?: boolean;
  /** The active Pokémon has no health left; undefined until the game says. */
  fainted?: boolean;
  /** The game's catch-up boost is on: giving up a fight costs no XP. */
  freeToLeave?: boolean;
  /** The game is asking to confirm there is a person; only the player answers it. */
  humanCheck?: boolean;
  /** The same account was opened somewhere else; reloading here would take it back. */
  sessionTaken?: boolean;
  /** Last message from the game's server. */
  lastFrameAt?: number;
  gold: number | null;
  diamonds: number | null;
  activePokemon: { id: string | null; name: string; level: number | null; shiny: boolean } | null;
  session: PokeIdleSessionTotals | null;
  supplies: PokeIdleSupply[];
  /** The game's own "ULTRA" economy mode; null until the page was read. */
  ultra: boolean | null;
  /** Hunts this account can enter, best XP first; null until the game sent the map. */
  bestHunts: BestHuntReport | null;
  /** Trainer XP still missing for the next level. */
  xpToNext: number | null;
  supplyUse: Record<PokeIdleSupplyKind, PokeIdleSupplyUse> | null;
  /** Gold each kind of item took from the session; null when a price is unknown. */
  spentGold?: Record<PokeIdleSupplyKind, number | null> | null;
  outland: PokeIdleOutland | null;
}

export interface PokeIdleOutlandTier {
  number: number;
  level: number;
  /** How many times the rare drops of the first tier. */
  rareMultiplier: number;
}

/** The Outland's rare drops depend on the tier picked in the game's map, not on the hunt. */
export interface PokeIdleOutland {
  chosen: PokeIdleOutlandTier;
  /** Best tier this level already opens. */
  best: PokeIdleOutlandTier;
  next: PokeIdleOutlandTier | null;
  /** Chance per kill in the chosen tier, before the account's own bonuses. */
  bossTokenChance: number;
  /** Any of the Key, Shiny Stone and Bicycle fragments. */
  fragmentChance: number;
}

export interface PokeIdleSummarySnapshot {
  profiles: Record<string, PokeIdleProfileSummary>;
}

/** What the screen gets: the hunt ranking shrunk to a summary, the full list only on request. */
export type PokeIdleProfileView = Omit<PokeIdleProfileSummary, 'bestHunts' | 'lastFrameAt'> & { hunts: HuntSummary | null };

export interface PokeIdleViewSnapshot {
  profiles: Record<string, PokeIdleProfileView>;
}

export function toPokeIdleView(snapshot: PokeIdleSummarySnapshot, goals: Record<string, AccountGoal> = {}): PokeIdleViewSnapshot {
  const profiles: Record<string, PokeIdleProfileView> = {};
  for (const [id, { bestHunts, lastFrameAt: _frame, ...rest }] of Object.entries(snapshot.profiles)) {
    profiles[id] = { ...rest, hunts: summarizeHunts(bestHunts, goals[id]) };
  }
  return { profiles };
}

export interface PokeIdleTracker {
  profileId: string;
  account: Record<string, unknown> | null;
  pokemons: Map<unknown, Record<string, unknown>>;
  hunts: Map<string, string>;
  huntDetails: HuntInfo[];
  typeChart: TypeChart;
  outlandTiers: ReadonlyArray<PokeIdleOutlandTier & { id: number }>;
  bossTokenChance: number;
  fragmentChance: number;
  bestHunts: BestHuntReport | null;
  /** What the last ranking was made from: the same inputs give back the same ranking object. */
  rankedFrom: {
    key: string;
    details: HuntInfo[];
    chart: TypeChart;
    species: SpeciesTable;
    /** Kills per hour of each pace the ranking used, and when it was made. */
    rates: Record<string, number>;
    at: number;
  } | null;
  /** Where the pace of the current hunt started being measured. */
  paceStart: { key: string; durationMs: number; kills: number } | null;
  catalog: Map<string, { id: number; kind: PokeIdleSupplyKind; name: string; price: number | null }>;
  ultra: boolean | null;
  humanCheck?: boolean;
  sessionTaken?: boolean;
  /** The game shows its login screen: it only does so when there is no login. */
  loginShown?: boolean;
  lastFrameAt?: number;
  /** Raw localStorage text per nick, used to spot which account is progressing. */
  stored: Map<string, string>;
  storedNick: string | null;
  session: PokeIdleSessionTotals | null;
  lastActivityAt: number | null;
  trackingSince: number;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asCount(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function asText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function asOptionalNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** The game's own ladder: [level that opens it, multiplier of the rare drops]. */
const OUTLAND_LADDER: ReadonlyArray<readonly [number, number]> = [
  [150, 1], [500, 1.1], [750, 1.15], [1_000, 1.25], [1_250, 1.3], [1_500, 1.5], [1_800, 1.65], [2_000, 1.85], [2_250, 2], [2_500, 2.15],
  [3_000, 2.3], [3_250, 2.45], [3_500, 2.6], [4_000, 2.75], [5_000, 3], [6_000, 3.25], [7_000, 3.5], [8_000, 3.75], [10_000, 4], [11_000, 4.25],
  [12_000, 4.5], [14_000, 5], [15_000, 5.25], [17_000, 6], [19_000, 6.5], [21_000, 7], [24_000, 7.5], [28_000, 8], [32_000, 8.5], [36_000, 9],
  [38_000, 9.5], [40_000, 10], [41_000, 10.5], [43_000, 11], [45_000, 12], [48_000, 13], [52_000, 14], [58_000, 16], [60_000, 17], [65_000, 20],
];
/** Accounts that picked a tier before the ladder grew keep the old numbers: tier -> level. */
const OLD_OUTLAND_TIERS: Readonly<Record<number, number>> = { 1: 150, 2: 1_000, 3: 2_000, 4: 4_000, 5: 8_000, 6: 16_000, 7: 24_000, 8: 36_000 };
const OUTLAND_TIERS = OUTLAND_LADDER.map(([level, rareMultiplier], i) => ({ id: 101 + i, number: i + 1, level, rareMultiplier }));

function readOutland(tracker: PokeIdleTracker, message: Record<string, unknown>): void {
  const tiers = (Array.isArray(message.outlandTiers) ? message.outlandTiers.map(asRecord) : [])
    .map((tier, i) => ({ id: asCount(tier?.tier), number: asCount(tier?.numero) || i + 1, level: asCount(tier?.nivel), rareMultiplier: asCount(tier?.mult) }))
    .filter((tier) => tier.id > 0 && tier.level > 0 && tier.rareMultiplier > 0)
    .sort((a, b) => a.level - b.level);
  if (tiers.length > 0) tracker.outlandTiers = tiers;
  const chance = (value: unknown, usual: number): number => asCount(value) || usual;
  const part = (key: string, field: string): unknown => {
    const rec = asRecord(message[key]);
    return field === 'fragmento' ? asRecord(rec?.fragmento)?.chanceDrop : rec?.[field];
  };
  tracker.bossTokenChance = chance(message.chanceBossToken, 0.0001);
  tracker.fragmentChance =
    chance(part('casas', 'fragmento'), 0.000004) + chance(part('shinyStone', 'chanceDrop'), 0.000004) + chance(part('bicicletas', 'fragmento'), 0.000004);
}

function summarizeOutland(tracker: PokeIdleTracker): PokeIdleOutland | null {
  const level = asCount(tracker.account?.level);
  const open = tracker.outlandTiers.filter((tier) => tier.level <= level);
  const best = open.at(-1);
  if (!best) return null;
  const plain = ({ number, level: at, rareMultiplier }: PokeIdleOutlandTier): PokeIdleOutlandTier => ({ number, level: at, rareMultiplier });
  const picked = asCount(tracker.account?.outlandTier);
  const pickedLevel = OLD_OUTLAND_TIERS[picked];
  const chosen = (pickedLevel ? open.filter((tier) => tier.level <= pickedLevel).at(-1) : open.find((tier) => tier.id === picked)) ?? open[0];
  const next = tracker.outlandTiers.find((tier) => tier.level > level);
  return {
    chosen: plain(chosen),
    best: plain(best),
    next: next ? plain(next) : null,
    bossTokenChance: tracker.bossTokenChance * chosen.rareMultiplier,
    fragmentChance: tracker.fragmentChance * chosen.rareMultiplier,
  };
}

export function createPokeIdleTracker(profileId: string, now = Date.now()): PokeIdleTracker {
  return {
    profileId,
    account: null,
    pokemons: new Map(),
    hunts: new Map(),
    huntDetails: [],
    typeChart: {},
    outlandTiers: OUTLAND_TIERS,
    bossTokenChance: 0.0001,
    fragmentChance: 0.000012,
    bestHunts: null,
    rankedFrom: null,
    paceStart: null,
    catalog: new Map(
      KNOWN_ITEMS.map(([id, kind, name, price]) => [`item:${id}`, { id, kind, name, price }]),
    ),
    ultra: null,
    stored: new Map(),
    storedNick: null,
    session: null,
    lastActivityAt: null,
    trackingSince: now,
  };
}

export function parsePokeIdleSession(raw: unknown): PokeIdleSessionTotals | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const durationMs = asCount(rec.ms);
  const hours = Math.max(durationMs, MIN_RATE_MS) / 3_600_000;
  const trainerXp = asCount(rec.xpTreinador);
  const pokemonXp = asCount(rec.xpPokemon);
  const gold = asCount(rec.gold);
  const used = (value: unknown): Record<string, number> =>
    Object.fromEntries(Object.entries(asRecord(value) ?? {}).filter(([, qty]) => asCount(qty) > 0).map(([id, qty]) => [id, asCount(qty)]));
  return {
    durationMs,
    spent: { ball: used(rec.bolas), potion: used(rec.pocoes), revive: used(rec.revives) },
    profitPerHour: null,
    trainerXp,
    pokemonXp,
    gold,
    trainerXpPerHour: Math.round(trainerXp / hours),
    pokemonXpPerHour: Math.round(pokemonXp / hours),
    goldPerHour: Math.round(gold / hours),
    kills: asCount(rec.abates),
    killsPerHour: Math.round(asCount(rec.abates) / hours),
    xpPerKill: asCount(rec.abates) > 0 ? Math.round(trainerXp / asCount(rec.abates)) : 0,
    captures: asCount(rec.capturas),
    shiniesSeen: asCount(rec.shiniesVistos),
    shiniesCaught: asCount(rec.shinies),
    drops: POKEIDLE_DROP_IDS.map((id) => ({ id, count: asCount(rec[id]) })).filter(
      (drop) => drop.count > 0,
    ),
  };
}

/** Same delta rules the game client uses to merge partial `estado` payloads. */
function mergeAccount(tracker: PokeIdleTracker, partial: Record<string, unknown>): void {
  const {
    cheio,
    pokemons,
    pkMud,
    pkParcial,
    pkFora,
    dexMud: _dexMud,
    dexFora: _dexFora,
    ...rest
  } = partial;
  const records = (value: unknown): Array<Record<string, unknown>> =>
    Array.isArray(value)
      ? value.map(asRecord).filter((r): r is Record<string, unknown> => r !== null)
      : [];

  if (cheio || !tracker.account) {
    tracker.account = rest;
    tracker.pokemons = new Map(records(pokemons).map((p) => [p.id, p]));
    return;
  }
  Object.assign(tracker.account, rest);
  if (Array.isArray(pokemons)) tracker.pokemons = new Map(records(pokemons).map((p) => [p.id, p]));
  for (const p of records(pkMud)) tracker.pokemons.set(p.id, p);
  for (const p of records(pkParcial)) {
    const current = tracker.pokemons.get(p.id);
    if (current) tracker.pokemons.set(p.id, { ...current, ...p });
  }
  if (Array.isArray(pkFora)) for (const id of pkFora) tracker.pokemons.delete(id);
}

function readCatalog(tracker: PokeIdleTracker, message: Record<string, unknown>): void {
  const entries = (value: unknown): Array<Record<string, unknown>> =>
    Array.isArray(value) ? value.map(asRecord).filter((r): r is Record<string, unknown> => r !== null) : [];
  for (const ball of entries(message.catalogoBolas)) {
    const id = asOptionalNumber(ball.id);
    const name = asText(ball.nome);
    // Same as the game's own session panel: a ball sold only for diamonds costs no gold.
    if (id !== null && name) tracker.catalog.set(`ball:${id}`, { id, kind: 'ball', name, price: asCount(ball.priceGold) });
  }
  for (const item of entries(message.itensNossos)) {
    const id = asOptionalNumber(item.id);
    const name = asText(item.name) ?? asText(item.nome);
    const kind = item.category === 'heal' ? 'potion' : item.category === 'revive' ? 'revive' : null;
    const price = asOptionalNumber(item.npcPrice) ?? tracker.catalog.get(`item:${id}`)?.price ?? null;
    if (id !== null && name && kind) tracker.catalog.set(`item:${id}`, { id, kind, name, price });
  }
}

const SUPPLY_ORDER: readonly PokeIdleSupplyKind[] = ['ball', 'potion', 'revive'];

/** What the automation uses, plus anything else in the bag: unselected empty items are noise. */
function listSupplies(tracker: PokeIdleTracker): PokeIdleSupply[] {
  const account = tracker.account;
  if (!account) return [];
  const balls = asRecord(account.balls) ?? {};
  const items = asRecord(account.items) ?? {};
  const automation = asRecord(account.automation) ?? {};
  const chosen = (field: string): Set<number> =>
    new Set(Array.isArray(automation[field]) ? (automation[field] as unknown[]).map(Number) : []);
  const selected = { ball: chosen('ballIds'), potion: chosen('potionIds'), revive: chosen('reviveIds') };
  return [...tracker.catalog.values()]
    .map(({ id, kind, name }) => ({
      id,
      kind,
      name,
      count: asCount((kind === 'ball' ? balls : items)[id]),
      selected: selected[kind].has(id),
    }))
    .filter((supply) => supply.selected || supply.count > 0)
    .sort((a, b) => SUPPLY_ORDER.indexOf(a.kind) - SUPPLY_ORDER.indexOf(b.kind) || a.id - b.id);
}

const TRACKED_FRAMES = new Set(['batalha', 'estado', 'welcome']);

/** Feeds one raw WebSocket text frame; unrelated frames are skipped without parsing. */
export function ingestPokeIdleFrame(
  tracker: PokeIdleTracker,
  payload: string,
  now = Date.now(),
): void {
  tracker.lastFrameAt = now;
  // The type normally leads the frame; only parse the others when it does not.
  const leadingType = /^\{"t":"([^"]+)"/.exec(payload)?.[1];
  if (leadingType && !TRACKED_FRAMES.has(leadingType)) return;
  if (leadingType === 'batalha') {
    tracker.lastActivityAt = now;
    return;
  }

  let message: Record<string, unknown> | null;
  try {
    message = asRecord(JSON.parse(payload));
  } catch {
    return;
  }
  if (!message || typeof message.t !== 'string' || !TRACKED_FRAMES.has(message.t)) return;
  if (message.t === 'batalha') {
    tracker.lastActivityAt = now;
    return;
  }
  if (message.t === 'welcome') {
    tracker.account = null;
    if (Array.isArray(message.hunts)) {
      tracker.hunts = new Map();
      tracker.huntDetails = [];
      tracker.typeChart = (asRecord(message.tabelaTipos) ?? {}) as TypeChart;
      for (const entry of message.hunts) {
        const hunt = asRecord(entry);
        const slug = asText(hunt?.slug);
        const name = asText(hunt?.nome);
        if (slug && name) tracker.hunts.set(slug, name);
        const level = asCount(hunt?.nivel);
        const species = Array.isArray(hunt?.especies)
          ? hunt.especies.map(asRecord).map((s) => ({ id: asCount(s?.pokeId), points: asCount(s?.pontos) || 1 })).filter((s) => s.id > 0)
          : [];
        if (slug && name && level > 0 && species.length > 0) tracker.huntDetails.push({ slug, name, level, species, outland: hunt?.area === 'outland' });
      }
    }
  }
  if (message.t === 'welcome') {
    readCatalog(tracker, message);
    readOutland(tracker, message);
  }
  const account = asRecord(message.estado);
  if (account) mergeAccount(tracker, account);
}

/** Feeds the `sessao-hunt:*` localStorage entries read from the page. */
export function ingestPokeIdleStorage(
  tracker: PokeIdleTracker,
  entries: Record<string, string>,
  now = Date.now(),
): void {
  tracker.ultra = entries[POKEIDLE_ULTRA_KEY] === '1';
  const accountNick = asText(tracker.account?.nick)?.toLowerCase() ?? null;
  const nicks: string[] = [];
  let changedNick: string | null = null;

  for (const [key, text] of Object.entries(entries)) {
    if (!key.startsWith(POKEIDLE_SESSION_KEY_PREFIX) || typeof text !== 'string') continue;
    const nick = key.slice(POKEIDLE_SESSION_KEY_PREFIX.length);
    if (!nick) continue;
    nicks.push(nick);
    const previous = tracker.stored.get(nick);
    if (previous !== undefined && previous !== text) changedNick = nick;
    tracker.stored.set(nick, text);
  }

  // One browser profile can hold sessions of several accounts: trust the logged-in nick first,
  // then whichever one is moving, and never guess between idle ones.
  const chosen =
    (accountNick && nicks.includes(accountNick) ? accountNick : null) ??
    (accountNick ? null : (changedNick ?? tracker.storedNick ?? (nicks.length === 1 ? nicks[0] : null)));
  if (!chosen) {
    if (accountNick) {
      tracker.storedNick = null;
      tracker.session = null;
    }
    return;
  }

  tracker.storedNick = chosen;
  if (changedNick === chosen) tracker.lastActivityAt = now;
  try {
    tracker.session = parsePokeIdleSession(JSON.parse(tracker.stored.get(chosen) ?? 'null'));
  } catch {
    tracker.session = null;
  }
}

function resolvePlace(tracker: PokeIdleTracker): { name: string | null; inCity: boolean; special: boolean } {
  const a = tracker.account;
  if (!a) return { name: null, inCity: false, special: false };
  const bossArena = asRecord(asRecord(a.boss)?.arena);
  if (bossArena) return { name: `Boss ${asText(bossArena.key) ?? ''}`.trim(), inCity: false, special: true };
  const mystic = asRecord(a.mistico);
  if (mystic) return { name: asText(mystic.nome) ?? L`Místico`, inCity: false, special: true };
  if (asRecord(a.safari)?.dentro) return { name: 'Safari', inCity: false, special: true };
  if (a.torre) return { name: L`Torre`, inCity: false, special: true };
  const slug = asText(a.huntSlug);
  if (!slug || a.noCentro || asRecord(a.casa)?.dentro) return { name: null, inCity: true, special: false };
  return { name: tracker.hunts.get(slug) ?? slug, inCity: false, special: false };
}

const SUPPLY_FORECAST_MIN_MS = 10 * 60_000;

/** What the items used in the session cost, by kind. */
export function sessionSpentGold(
  session: PokeIdleSessionTotals,
  priceOf: (kind: PokeIdleSupplyKind, id: string) => number | null,
): Record<PokeIdleSupplyKind, number | null> {
  const result = {} as Record<PokeIdleSupplyKind, number | null>;
  for (const kind of SUPPLY_ORDER) {
    result[kind] = Object.entries(session.spent[kind]).reduce<number | null>((sum, [id, qty]) => {
      const price = priceOf(kind, id);
      return sum === null || price === null ? null : sum + price * qty;
    }, 0);
  }
  return result;
}

/** Gold left after paying for what the session used, per hour; null if a used item has no known price. */
export function sessionProfitPerHour(
  session: PokeIdleSessionTotals,
  priceOf: (kind: PokeIdleSupplyKind, id: string) => number | null,
): number | null {
  let cost = 0;
  for (const spent of Object.values(sessionSpentGold(session, priceOf))) {
    if (spent === null) return null;
    cost += spent;
  }
  return Math.round((session.gold - cost) / (Math.max(session.durationMs, MIN_RATE_MS) / 3_600_000));
}

/** How long the chosen balls, potions and revives last at this session's pace. */
export function supplyForecast(
  supplies: readonly PokeIdleSupply[],
  session: PokeIdleSessionTotals | null,
  hunting: boolean,
): Record<PokeIdleSupplyKind, PokeIdleSupplyUse> {
  const result = {} as Record<PokeIdleSupplyKind, PokeIdleSupplyUse>;
  for (const kind of SUPPLY_ORDER) {
    const chosen = supplies.filter((supply) => supply.kind === kind && supply.selected);
    const stock = chosen.reduce((sum, supply) => sum + supply.count, 0);
    const used = session ? Object.values(session.spent[kind]).reduce((sum, qty) => sum + qty, 0) : 0;
    const hours = session ? Math.max(session.durationMs, MIN_RATE_MS) / 3_600_000 : 0;
    const perHour = hours > 0 ? used / hours : 0;
    const known = hunting && session !== null && session.durationMs >= SUPPLY_FORECAST_MIN_MS && used > 0 && chosen.length > 0;
    result[kind] = { stock, selected: chosen.length > 0, perHour: Math.round(perHour), hoursLeft: known ? (stock === 0 ? 0 : stock / perHour) : null };
  }
  return result;
}

export function summarizePokeIdleTracker(
  tracker: PokeIdleTracker,
  now = Date.now(),
): PokeIdleProfileSummary {
  const account = tracker.account;
  const place = resolvePlace(tracker);
  const activityAt = tracker.lastActivityAt;

  let status: PokeIdleStatus;
  if (place.inCity) status = 'city';
  else if (activityAt !== null && now - activityAt <= POKEIDLE_QUIET_MS) status = 'hunting';
  else if (activityAt === null && now - tracker.trackingSince <= POKEIDLE_QUIET_MS) status = 'waiting';
  else if (!account && !tracker.session) status = 'waiting';
  else status = 'stopped';

  const xp = asOptionalNumber(account?.xp);
  const xpFloor = asOptionalNumber(account?.xpNivel) ?? 0;
  const xpNext = asOptionalNumber(account?.xpProximo);
  const levelPercent =
    xp !== null && xpNext !== null && xpNext > xpFloor
      ? Math.min(100, Math.max(0, ((xp - xpFloor) / (xpNext - xpFloor)) * 100))
      : null;

  const active = tracker.pokemons.get(account?.activeId);
  const activeName = asText(active?.apelido) ?? asText(active?.nome);
  const supplies = listSupplies(tracker);
  const priceOf = (kind: PokeIdleSupplyKind, id: string): number | null =>
    tracker.catalog.get(`${kind === 'ball' ? 'ball' : 'item'}:${id}`)?.price ?? null;
  const session = tracker.session
    ? {
        ...tracker.session,
        drops: tracker.session.drops.map((d) => ({ ...d })),
        profitPerHour: sessionProfitPerHour(tracker.session, priceOf),
      }
    : null;

  return {
    profileId: tracker.profileId,
    status,
    signedOut: tracker.loginShown === true || (!account && !tracker.session && now - tracker.trackingSince > POKEIDLE_QUIET_MS),
    lastActivityAt: activityAt,
    nick: asText(account?.nick) ?? tracker.storedNick,
    level: asOptionalNumber(account?.level),
    levelPercent,
    huntName: place.name,
    huntSlug: place.inCity || place.special ? null : asText(tracker.account?.huntSlug),
    inSpecialPlace: place.special,
    inHouse: Boolean(asRecord(account?.casa)?.dentro),
    fainted: asOptionalNumber(active?.hp) === null ? undefined : asOptionalNumber(active?.hp) === 0,
    freeToLeave: Boolean(asRecord(account?.loja)?.atrasados),
    humanCheck: tracker.humanCheck === true,
    sessionTaken: tracker.sessionTaken === true,
    lastFrameAt: tracker.lastFrameAt,
    gold: asOptionalNumber(account?.gold),
    diamonds: asOptionalNumber(account?.diamonds),
    activePokemon:
      active && activeName
        ? {
            id: account?.activeId === undefined || account.activeId === null ? null : String(account.activeId),
            name: activeName,
            level: asOptionalNumber(active.level),
            shiny: Boolean(active.shiny),
          }
        : null,
    session,
    supplies,
    ultra: tracker.ultra,
    bestHunts: tracker.bestHunts,
    xpToNext: xp !== null && xpNext !== null && xpNext > xp ? xpNext - xp : null,
    supplyUse: account ? supplyForecast(supplies, session, status === 'hunting') : null,
    spentGold: session ? sessionSpentGold(session, priceOf) : null,
    outland: summarizeOutland(tracker),
  };
}

/** The server's own XP multiplier, leaving out the parts that already expired. */
export function activeXpBonus(account: Record<string, unknown> | null, now: number): { trainer: number; pokemon: number } {
  const bonus = asRecord(account?.bonusXp);
  const factor = (rec: Record<string, unknown> | null, key: string): number => Number(rec?.[key]) || 1;
  let trainer = factor(bonus, 'tr');
  let pokemon = factor(bonus, 'pk');
  for (const entry of Array.isArray(bonus?.partes) ? bonus.partes : []) {
    const part = asRecord(entry);
    const until = Number(part?.ate);
    if (!(until > 0) || until > now) continue;
    trainer /= factor(part, 'tr');
    pokemon /= factor(part, 'pk');
  }
  return { trainer, pokemon };
}

const PACE_MIN_MS = 5 * 60_000;
const PACE_MIN_KILLS = 30;

/**
 * Refreshes the hunt ranking and learns the pace of the current hunt. `paces` belongs to this
 * account and is updated in place; returns true when it changed and should be saved.
 */
export function updateBestHunts(tracker: PokeIdleTracker, species: SpeciesTable, paces: Record<string, HuntPace>, now: number): boolean {
  const account = tracker.account;
  const active = tracker.pokemons.get(account?.activeId);
  const fighter: HuntFighter = { speciesId: asCount(active?.speciesId), level: asCount(active?.level), ivs: asRecord(active?.ivs) ?? {} };
  if (!account || !species[fighter.speciesId] || fighter.level <= 0 || tracker.huntDetails.length === 0) {
    tracker.bestHunts = null;
    return false;
  }
  const trainerLevel = asCount(account.level);
  const day = asRecord(account.diaSazonal);
  const dayEnd = Number(day?.fim);
  const dayType = dayEnd > 0 && dayEnd <= now ? null : asText(day?.tipo);
  const median = asCount(asRecord(account.loja)?.medianaServidor);
  const conditions = { fighter, species, chart: tracker.typeChart, dayType, shielded: median > 1 && trainerLevel < median };
  const bonus = activeXpBonus(account, now);
  const place = resolvePlace(tracker);
  const slug = asText(account.huntSlug);
  const hunt = place.inCity || place.name !== tracker.hunts.get(slug ?? '') ? undefined : tracker.huntDetails.find((entry) => entry.slug === slug);

  let changed = false;
  const session = tracker.session;
  if (hunt && session) {
    const key = `${hunt.slug}|${String(account.activeId)}|${dayType ?? ''}`;
    const start = tracker.paceStart;
    if (!start || start.key !== key || session.kills < start.kills || session.durationMs < start.durationMs) {
      // The session only counts from its beginning when every kill in it was worth this hunt's XP.
      const expected = xpOfLevel(hunt.level) * bonus.trainer;
      const wholeSession = !start && session.kills > 0 && Math.abs(session.xpPerKill / expected - 1) < 0.005;
      tracker.paceStart = { key, durationMs: wholeSession ? 0 : session.durationMs, kills: wholeSession ? 0 : session.kills };
    }
    const from = tracker.paceStart;
    const ms = from ? session.durationMs - from.durationMs : 0;
    const kills = from ? session.kills - from.kills : 0;
    const fight = huntFight(hunt, conditions);
    if (fight && ms >= PACE_MIN_MS && kills >= PACE_MIN_KILLS && paces[hunt.slug]?.kills !== kills) {
      paces[hunt.slug] = { killsPerHour: (kills * 3_600_000) / ms, load: fight.load, kills, at: now };
      changed = true;
    }
  }
  // Ranking hundreds of hunts is the costly part: redone only when something it uses changed.
  // Which hunts have a pace (newest first) and their load are in the key, so a first measure or a
  // new hunt ranks at once; the pace of the current hunt moves with every kill, so small drifts wait.
  const measured = Object.entries(paces)
    .sort(([a, x], [b, y]) => y.at - x.at || (a < b ? -1 : 1))
    .map(([slug, pace]) => [slug, pace.load]);
  const key = JSON.stringify([fighter, trainerLevel, dayType, conditions.shielded, bonus.trainer, bonus.pokemon, hunt?.slug ?? null, measured]);
  const rates = Object.fromEntries(Object.entries(paces).map(([slug, pace]) => [slug, pace.killsPerHour]));
  const cached = tracker.rankedFrom;
  if (
    tracker.bestHunts &&
    cached &&
    cached.key === key &&
    cached.details === tracker.huntDetails &&
    cached.chart === tracker.typeChart &&
    cached.species === species &&
    !paceMoved(cached.rates, rates, now - cached.at)
  ) {
    return changed;
  }
  tracker.bestHunts = rankHunts({
    ...conditions,
    hunts: tracker.huntDetails,
    currentSlug: hunt?.slug ?? null,
    trainerLevel,
    trainerBonus: bonus.trainer,
    pokemonBonus: bonus.pokemon,
    paces,
  });
  tracker.rankedFrom = { key, details: tracker.huntDetails, chart: tracker.typeChart, species, rates, at: now };
  return changed;
}

/** A measured pace this close to the ranked one changes no order; it is ranked again only after a while. */
export const PACE_DRIFT_PERCENT = 1;
export const PACE_RERANK_MS = 5 * 60_000;

/**
 * True when the paces moved enough since the last ranking to rank again: any change once
 * PACE_RERANK_MS passed, otherwise only a drift of PACE_DRIFT_PERCENT or more in one of them.
 */
export function paceMoved(ranked: Record<string, number>, rates: Record<string, number>, sinceMs: number): boolean {
  for (const [slug, rate] of Object.entries(rates)) {
    const before = ranked[slug];
    if (before === rate) continue;
    if (before === undefined || !(before > 0) || sinceMs >= PACE_RERANK_MS) return true;
    if ((Math.abs(rate / before - 1) * 100) >= PACE_DRIFT_PERCENT) return true;
  }
  return Object.keys(ranked).some((slug) => !(slug in rates));
}

/** Validates the saved paces: unreadable entries are dropped. */
export function normalizePaces(raw: unknown): Record<string, Record<string, HuntPace>> {
  const accounts: Record<string, Record<string, HuntPace>> = {};
  for (const [nick, hunts] of Object.entries(asRecord(raw) ?? {})) {
    const clean: Record<string, HuntPace> = {};
    for (const [slug, value] of Object.entries(asRecord(hunts) ?? {})) {
      const pace = asRecord(value);
      const entry = { killsPerHour: asCount(pace?.killsPerHour), load: asCount(pace?.load), kills: asCount(pace?.kills), at: asCount(pace?.at) };
      if (entry.killsPerHour > 0 && entry.load > 0) clean[slug] = entry;
    }
    accounts[nick] = clean;
  }
  return accounts;
}
