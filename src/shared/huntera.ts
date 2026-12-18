import { L } from './messages';

export const HUNTERA_ORIGIN = 'https://huntera.com.br';
export const HUNTERA_CLIENT_VERSION = '0.3.0+e0';
export const HUNTERA_TWITCH_CHANNEL = 'hunteratv';

const HUNTERA_MASK_SEED = 1213550164;
const FLAG_COMPRESSED = 1;
const FLAG_BATCHED = 2;

/**
 * Strictly read-only client-to-server opcodes used by Huntera Eco Mode.
 * No gameplay actions (walking, attacking, trading, buying, selling) are ever sent.
 */
export const HUNTERA_CLIENT_OPCODES = {
  authenticate: 2,
  'client-ready': 10,
  ping: 58,
  'twitch-open': 224,
} as const;

export type HunteraReadOnlyClientType = keyof typeof HUNTERA_CLIENT_OPCODES;

/**
 * Subset of Huntera server-to-client opcodes needed for Eco Mode telemetry & alerts.
 */
export const HUNTERA_SERVER_OPCODE_TO_TYPE: ReadonlyMap<number, string> = new Map<number, string>([
  [9, 'bestiary-progress'],
  [14, 'coins'],
  [30, 'experience-gain'],
  [40, 'hunt-analyzer-session'],
  [41, 'hunt-analyzer-update'],
  [42, 'hunt-catalog'],
  [43, 'hunt-exit-rules'],
  [46, 'hunt-leave-pending'],
  [47, 'hunt-pending'],
  [54, 'instance-enter'],
  [55, 'inventory-delta'],
  [57, 'item-values'],
  [58, 'login-queued'],
  [60, 'loot-drop'],
  [72, 'party-update'],
  [73, 'player-died'],
  [74, 'player-inventory'],
  [77, 'player-stats'],
  [79, 'players-online'],
  [80, 'pong'],
  [82, 'prey-state'],
  [103, 'welcome'],
  [143, 'daily-boss-status'],
  [167, 'dps-breakdown'],
  [184, 'player-vitals'],
  [191, 'boss-route'],
  [199, 'hunt-report'],
  [208, 'twitch-state'],
  [216, 'hunt-route-run'],
]);

export type HunteraEcoStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'auth-required'
  | 'select-character'
  | 'challenge-required'
  | 'superseded'
  | 'error';

export type HunteraAlertKind =
  | 'death'
  | 'hunt-stopped'
  | 'connection-lost'
  | 'low-stamina'
  | 'prey-ending'
  | 'imbuement-ending'
  | 'level-up'
  | 'rare-loot'
  | 'low-supplies'
  | 'backpack-full';

export type HunteraCharacterId = string | number;

export interface HunteraSkillSummary {
  id: string;
  label: string;
  level: number;
  bonus: number;
  progressPercent: number;
}

export interface HunteraSupplySummary {
  itemId: number;
  name: string;
  count: number;
}

export interface HunteraHuntRouteSummary {
  stops: Array<{ huntId: string; name: string; tier: number }>;
  current: number;
  changing: boolean;
  lapAt: number;
  lapTotal: number;
  leader: string | null;
}

export interface HunteraCharacterSummary {
  id: HunteraCharacterId;
  name: string;
  level: number;
  vocation: string | null;
  online: boolean;
}

export interface HunteraAnalyzerItem {
  itemId: number;
  name: string;
  count: number;
  value: number;
}

export interface HunteraPreySummary {
  slotIndex: number;
  state: string;
  monsterName: string | null;
  bonusType: string | null;
  stars: number;
  percent: number;
  remainingMs: number;
  totalMs: number;
}

export interface HunteraImbuementSummary {
  itemSlot: string;
  itemName: string;
  name: string;
  category: string;
  tier: number;
  remainingMs: number;
  totalMs: number;
}

export interface HunteraHuntMonsterProgress {
  name: string;
  bestiaryId: string;
  kills: number;
  stage: number;
  killsRequired: number;
}

export interface HunteraPartyMemberSummary {
  id: number;
  name: string;
  level: number;
  vocation: string | null;
  healthPercent: number;
  manaPercent: number;
  dps: number;
  hps: number;
  damageTotal: number;
  healTotal: number;
}

export interface HunteraBossRouteSummary {
  itinerary: string[];
  current: number;
  down: boolean;
}

export interface HunteraAlertItem {
  id: string;
  kind: HunteraAlertKind;
  title: string;
  message: string;
  timestamp: number;
}

export interface HunteraEcoAlertsConfig {
  enabled: boolean;
  staminaThresholdMin: number;
  preyThresholdMin: number;
  imbuementThresholdMin: number;
  lowSupplyThreshold: number;
  rareLootMinValue: number;
  notifyLevelUp: boolean;
  discordWebhookEnabled: boolean;
  discordWebhookUrl: string;
  discordDigestIntervalMin: number;
  universalCrashDiscord: boolean;
  universalNotificationsDiscord: boolean;
}

export type HunteraHuntEndReason =
  | 'left'
  | 'died'
  | 'stamina'
  | 'session'
  | 'gold'
  | 'capacity'
  | 'party'
  | 'loggedOut';

/** Why/where the character is standing still (null while hunting or before the first snapshot). */
export interface HunteraIdleSummary {
  place: 'city' | 'training' | 'dead';
  since: number;
  huntName: string | null;
  reason: HunteraHuntEndReason | null;
  /** True when the server stated the reason; false when inferred from the last telemetry. */
  reasonConfirmed: boolean;
}

export interface HunteraEcoProfileSnapshot {
  profileId: string;
  enabled: boolean;
  status: HunteraEcoStatus;
  errorMessage: string | null;
  latencyMs: number | null;
  updatedAt: number | null;
  characters: HunteraCharacterSummary[];
  selectedCharacterId: HunteraCharacterId | null;
  playerId: number | null;
  characterName: string | null;
  vocation: string | null;
  level: number | null;
  health: number;
  maxHealth: number;
  mana: number;
  maxMana: number;
  manaShield: number;
  manaShieldMax: number;
  experience: number;
  experienceNeeded: number;
  timeToLevelMs: number | null;
  /** Total capacity in 1/100 oz. */
  capacity: number | null;
  /** What can still be carried, in 1/100 oz: total minus backpack, satchel and equipment. */
  freeCapacity: number | null;
  gold: number | null;
  coins: number | null;
  staminaMs: number | null;
  staminaDraining: boolean;
  huntSessionRemainingMs: number | null;
  xpBonusPercent: number;
  xpScrollMs: number | null;
  scenarioId: string | null;
  huntName: string | null;
  ambience: string | null;
  isHunting: boolean;
  idle: HunteraIdleSummary | null;
  skills: HunteraSkillSummary[];
  backpack: {
    usedSlots: number;
    totalSlots: number;
    carriedWeight: number;
  };
  satchelSupplies: HunteraSupplySummary[];
  analyzer: {
    /** 'local' = tallied here from kill/XP/loot events since Eco connected (no server analyzer). */
    source: 'server' | 'local';
    startedAt: number | null;
    durationMs: number;
    kills: number;
    experience: number;
    rawExperience: number;
    xpPerHour: number;
    rawXpPerHour: number;
    lootValue: number;
    waste: number;
    balance: number;
    profitPerHour: number;
    topLoot: HunteraAnalyzerItem[];
    topSupplies: HunteraAnalyzerItem[];
  };
  preys: HunteraPreySummary[];
  imbuements: HunteraImbuementSummary[];
  bestiary: {
    completed: number;
    total: number;
    bonusPercent: number;
    damagePercent: number;
    killsRequired: number;
    currentHuntMonsters: HunteraHuntMonsterProgress[];
  };
  party: {
    leaderId: number | null;
    members: HunteraPartyMemberSummary[];
  };
  huntRoute: HunteraHuntRouteSummary | null;
  bossRoute: HunteraBossRouteSummary | null;
  twitch: {
    available: boolean;
    linked: boolean;
    broadcast: boolean;
    following: boolean;
    login: string | null;
    channel: string;
  } | null;
  twitchBonuses: {
    loot: boolean;
    follow: boolean;
    stamina: boolean;
  };
  recentAlerts: HunteraAlertItem[];
}

export interface HunteraEcoSnapshot {
  alerts: HunteraEcoAlertsConfig;
  profiles: Record<string, HunteraEcoProfileSnapshot>;
}

export interface HunteraCatalogEntry {
  id: string;
  name: string;
  monsters: Array<{ name: string; bestiaryId: string }>;
}

export interface HunteraEquipmentEntry {
  slot: string;
  name: string;
  imbuements: Array<{
    name: string;
    category: string;
    tier: number;
    remainingMs: number;
    totalMs: number;
  }>;
}

export interface HunteraSlotItem {
  itemId: number;
  name: string;
  count: number;
  weight: number;
}

export interface HunteraReducerContext {
  catalogById: Map<string, HunteraCatalogEntry>;
  bestiaryKills: Record<string, number>;
  bestiaryStages: Record<string, number>;
  equipmentBySlot: Map<string, HunteraEquipmentEntry>;
  backpackSlots: Array<HunteraSlotItem | null>;
  satchelSlots: Array<HunteraSlotItem | null>;
  equipmentWeights: Map<string, number>;
  seenInitialStats: boolean;
  seenInitialAnalyzer: boolean;
  seenLootCounts: Map<number, number>;
  firedAlertKeys: Set<string>;
  seenInstance: boolean;
  /** Official reason received before the city instance itself. */
  pendingEndReason: HunteraHuntEndReason | null;
  bestiaryBaselineSeen: boolean;
  exitOnCapacity: boolean;
  npcValues: Map<number, number>;
  serverAnalyzer: boolean;
  localAnalyzer: HunteraLocalAnalyzer;
}

export interface HunteraLocalAnalyzer {
  startedAt: number | null;
  kills: number;
  experience: number;
  loot: Map<number, HunteraAnalyzerItem>;
}

const DISCORD_WEBHOOK_RE =
  /^https:\/\/(?:(?:ptb|canary)\.)?(?:discord\.com|discordapp\.com)\/api\/webhooks\/\d{15,22}\/[A-Za-z0-9_-]{32,128}$/;

export function isValidDiscordWebhookUrl(candidate: unknown): candidate is string {
  if (typeof candidate !== 'string') return false;
  const trimmed = candidate.trim();
  if (!trimmed || trimmed.length > 260) return false;
  return DISCORD_WEBHOOK_RE.test(trimmed);
}

export function computeTimeToLevelMs(
  experience: number,
  experienceNeeded: number,
  xpPerHour: number,
): number | null {
  if (xpPerHour <= 0 || experienceNeeded <= 0) return null;
  const remaining = experienceNeeded - experience;
  if (remaining <= 0) return 0;
  const ms = Math.round((remaining / xpPerHour) * 3_600_000);
  if (!Number.isFinite(ms) || ms > 365 * 24 * 3_600_000) return null;
  return ms;
}

export function isHunteraUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    return host === 'huntera.com.br' || host.endsWith('.huntera.com.br');
  } catch {
    return false;
  }
}

export function isHunteraGame(game: { id: string; url: string } | undefined | null): boolean {
  if (!game) return false;
  return game.id === 'huntera' || isHunteraUrl(game.url);
}

export function createDefaultHunteraAlertsConfig(): HunteraEcoAlertsConfig {
  return {
    enabled: true,
    staminaThresholdMin: 60,
    preyThresholdMin: 10,
    imbuementThresholdMin: 15,
    lowSupplyThreshold: 20,
    rareLootMinValue: 25_000,
    notifyLevelUp: true,
    discordWebhookEnabled: false,
    discordWebhookUrl: '',
    discordDigestIntervalMin: 0,
    universalCrashDiscord: true,
    universalNotificationsDiscord: false,
  };
}

export function normalizeHunteraAlertsConfig(raw: unknown): HunteraEcoAlertsConfig {
  const defaults = createDefaultHunteraAlertsConfig();
  if (!raw || typeof raw !== 'object') return defaults;
  const rec = raw as Record<string, unknown>;
  const clampInt = (val: unknown, min: number, max: number, fallback: number): number => {
    if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
    return Math.max(min, Math.min(max, Math.round(val)));
  };
  const rawUrl = typeof rec.discordWebhookUrl === 'string' ? rec.discordWebhookUrl.trim() : '';
  const validUrl = isValidDiscordWebhookUrl(rawUrl) ? rawUrl : '';
  const allowedDigest = new Set([0, 30, 60, 120, 240]);
  const digestMin =
    typeof rec.discordDigestIntervalMin === 'number' && allowedDigest.has(rec.discordDigestIntervalMin)
      ? rec.discordDigestIntervalMin
      : defaults.discordDigestIntervalMin;
  return {
    enabled: typeof rec.enabled === 'boolean' ? rec.enabled : defaults.enabled,
    staminaThresholdMin: clampInt(rec.staminaThresholdMin, 5, 600, defaults.staminaThresholdMin),
    preyThresholdMin: clampInt(rec.preyThresholdMin, 1, 120, defaults.preyThresholdMin),
    imbuementThresholdMin: clampInt(
      rec.imbuementThresholdMin,
      1,
      240,
      defaults.imbuementThresholdMin,
    ),
    lowSupplyThreshold: clampInt(rec.lowSupplyThreshold, 0, 500, defaults.lowSupplyThreshold),
    rareLootMinValue: clampInt(rec.rareLootMinValue, 0, 10_000_000, defaults.rareLootMinValue),
    notifyLevelUp: typeof rec.notifyLevelUp === 'boolean' ? rec.notifyLevelUp : defaults.notifyLevelUp,
    discordWebhookEnabled:
      Boolean(validUrl) &&
      (typeof rec.discordWebhookEnabled === 'boolean'
        ? rec.discordWebhookEnabled
        : defaults.discordWebhookEnabled),
    discordWebhookUrl: validUrl,
    discordDigestIntervalMin: validUrl ? digestMin : 0,
    universalCrashDiscord:
      typeof rec.universalCrashDiscord === 'boolean'
        ? rec.universalCrashDiscord
        : defaults.universalCrashDiscord,
    universalNotificationsDiscord:
      typeof rec.universalNotificationsDiscord === 'boolean'
        ? rec.universalNotificationsDiscord
        : defaults.universalNotificationsDiscord,
  };
}

export interface HunteraDiscordDigestEmbed {
  title: string;
  description: string;
  color: number;
  fields: Array<{ name: string; value: string; inline: boolean }>;
  timestamp: string;
  footer: { text: string };
}

/**
 * Pure builder for the periodic Huntera Eco Mode Discord digest embed.
 */
export function buildHunteraDigestEmbed(
  profiles: readonly HunteraEcoProfileSnapshot[],
  now = Date.now(),
): HunteraDiscordDigestEmbed | null {
  const connected = profiles.filter((p) => p.enabled && p.status === 'connected');
  if (connected.length === 0) return null;

  let totalXpH = 0;
  let totalProfitH = 0;
  const fields: Array<{ name: string; value: string; inline: boolean }> = [];

  for (const p of connected.slice(0, 8)) {
    totalXpH += p.analyzer.xpPerHour;
    totalProfitH += p.analyzer.profitPerHour;
    const sign = p.analyzer.profitPerHour >= 0 ? '+' : '';
    const charTitle = `${p.characterName ?? p.profileId}${p.level !== null ? ` (Lv ${p.level})` : ''}`;
    const loc = p.isHunting
      ? `⚔ ${p.huntName ?? 'Hunt'}`
      : p.idle?.place === 'dead'
        ? L`☠ Morto`
        : p.idle?.place === 'training'
          ? L`🎯 Treinando`
          : L`🏠 Cidade`;
    const stam = p.staminaMs !== null ? formatHunteraDurationMs(p.staminaMs) : '—';
    const ttl = p.timeToLevelMs !== null ? L` · Próx. Lv ~${formatHunteraDurationMs(p.timeToLevelMs)}` : '';
    fields.push({
      name: charTitle,
      value: `${loc}\nXP/h: **${formatHunteraCompactNumber(p.analyzer.xpPerHour)}** · Profit/h: **${sign}${formatHunteraCompactNumber(p.analyzer.profitPerHour)} gp**\nStamina: ${stam}${ttl}`,
      inline: false,
    });
  }

  const totalSign = totalProfitH >= 0 ? '+' : '';
  const description =
    connected.length >= 2
      ? L`**Total (${connected.length} contas):** ${formatHunteraCompactNumber(totalXpH)} XP/h · ${totalSign}${formatHunteraCompactNumber(totalProfitH)} gp/h`
      : L`Resumo periódico do Modo Economia do Huntera.`;

  return {
    title: L`📊 Huntera Eco · Resumo Periódico`,
    description,
    color: 0xeab308,
    fields,
    timestamp: new Date(now).toISOString(),
    footer: { text: 'MithHub · Huntera Eco' },
  };
}

export function createEmptyHunteraProfileSnapshot(
  profileId: string,
  enabled = false,
): HunteraEcoProfileSnapshot {
  return {
    profileId,
    enabled,
    status: 'idle',
    errorMessage: null,
    latencyMs: null,
    updatedAt: null,
    characters: [],
    selectedCharacterId: null,
    playerId: null,
    characterName: null,
    vocation: null,
    level: null,
    health: 0,
    maxHealth: 0,
    mana: 0,
    maxMana: 0,
    manaShield: 0,
    manaShieldMax: 0,
    experience: 0,
    experienceNeeded: 0,
    timeToLevelMs: null,
    capacity: null,
    freeCapacity: null,
    gold: null,
    coins: null,
    staminaMs: null,
    staminaDraining: false,
    huntSessionRemainingMs: null,
    xpBonusPercent: 0,
    xpScrollMs: null,
    scenarioId: null,
    huntName: null,
    ambience: null,
    isHunting: false,
    idle: null,
    skills: [],
    backpack: {
      usedSlots: 0,
      totalSlots: 0,
      carriedWeight: 0,
    },
    satchelSupplies: [],
    analyzer: {
      source: 'local',
      startedAt: null,
      durationMs: 0,
      kills: 0,
      experience: 0,
      rawExperience: 0,
      xpPerHour: 0,
      rawXpPerHour: 0,
      lootValue: 0,
      waste: 0,
      balance: 0,
      profitPerHour: 0,
      topLoot: [],
      topSupplies: [],
    },
    preys: [],
    imbuements: [],
    bestiary: {
      completed: 0,
      total: 0,
      bonusPercent: 0,
      damagePercent: 0,
      killsRequired: 0,
      currentHuntMonsters: [],
    },
    party: {
      leaderId: null,
      members: [],
    },
    huntRoute: null,
    bossRoute: null,
    twitch: null,
    twitchBonuses: {
      loot: false,
      follow: false,
      stamina: false,
    },
    recentAlerts: [],
  };
}

function createLocalAnalyzer(startedAt: number | null = null): HunteraLocalAnalyzer {
  return { startedAt, kills: 0, experience: 0, loot: new Map() };
}

export function createHunteraReducerContext(): HunteraReducerContext {
  return {
    catalogById: new Map(),
    bestiaryKills: {},
    bestiaryStages: {},
    equipmentBySlot: new Map(),
    backpackSlots: [],
    satchelSlots: [],
    equipmentWeights: new Map(),
    seenInitialStats: false,
    seenInitialAnalyzer: false,
    seenLootCounts: new Map(),
    firedAlertKeys: new Set(),
    seenInstance: false,
    pendingEndReason: null,
    bestiaryBaselineSeen: false,
    exitOnCapacity: false,
    npcValues: new Map(),
    serverAnalyzer: false,
    localAnalyzer: createLocalAnalyzer(),
  };
}

/**
 * Exact xorshift32 stream mask used by Huntera's WebSocket framing.
 */
export function hunteraXorMask(buf: Uint8Array, key: number): void {
  let state = (key ^ HUNTERA_MASK_SEED) >>> 0;
  if (state === 0) state = HUNTERA_MASK_SEED;
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const aligned = buf.length & -4;
  let i = 0;
  for (; i < aligned; i += 4) {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    view.setUint32(i, view.getUint32(i, true) ^ state, true);
  }
  if (i < buf.length) {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    for (; i < buf.length; i += 1) {
      buf[i] ^= (state >>> ((i & 3) << 3)) & 255;
    }
  }
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export function encodeHunteraClientFrame(
  type: HunteraReadOnlyClientType,
  payload: Record<string, unknown> = {},
  explicitKey?: number,
): Uint8Array {
  const opcode = HUNTERA_CLIENT_OPCODES[type];
  const body = textEncoder.encode(JSON.stringify([opcode, payload]));
  const key = (explicitKey ?? Math.floor(Math.random() * 0x1_0000_0000)) >>> 0;
  const frame = new Uint8Array(5 + body.length);
  frame[0] = key & 255;
  frame[1] = (key >>> 8) & 255;
  frame[2] = (key >>> 16) & 255;
  frame[3] = (key >>> 24) & 255;
  frame[4] = 0;
  frame.set(body, 5);
  hunteraXorMask(frame.subarray(4), key);
  return frame;
}

function unmaskFrame(raw: Uint8Array): { flags: number; body: Uint8Array } | null {
  if (raw.length < 5) return null;
  const key = (raw[0] | (raw[1] << 8) | (raw[2] << 16) | (raw[3] << 24)) >>> 0;
  const copy = new Uint8Array(raw.subarray(4));
  hunteraXorMask(copy, key);
  return { flags: copy[0], body: copy.subarray(1) };
}

export type InflateRawFn = (data: Uint8Array) => Uint8Array;

function decodeSinglePayload(
  raw: Uint8Array,
  inflateRaw?: InflateRawFn,
  opcodeMap: ReadonlyMap<number, string> = HUNTERA_SERVER_OPCODE_TO_TYPE,
): Record<string, unknown> | null {
  const unmasked = unmaskFrame(raw);
  if (!unmasked) return null;
  if ((unmasked.flags & ~FLAG_COMPRESSED) !== 0) return null;

  let bodyBytes: Uint8Array = unmasked.body;
  if ((unmasked.flags & FLAG_COMPRESSED) !== 0) {
    if (!inflateRaw) return null;
    try {
      bodyBytes = inflateRaw(bodyBytes);
    } catch {
      return null;
    }
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(textDecoder.decode(bodyBytes));
  } catch {
    return null;
  }

  if (!Array.isArray(parsed) || parsed.length !== 2) return null;
  const [opcode, data] = parsed;
  if (typeof opcode !== 'number' || !data || typeof data !== 'object' || Array.isArray(data)) {
    return null;
  }
  const type = opcodeMap.get(opcode);
  if (!type) return null;
  return { ...(data as Record<string, unknown>), type };
}

export function decodeHunteraServerFrames(
  input: ArrayBuffer | Uint8Array,
  inflateRaw?: InflateRawFn,
): Array<Record<string, unknown>> {
  const raw =
    input instanceof Uint8Array
      ? input
      : new Uint8Array(input);
  const unmasked = unmaskFrame(raw);
  if (!unmasked) return [];

  if ((unmasked.flags & FLAG_BATCHED) === 0) {
    const single = decodeSinglePayload(raw, inflateRaw);
    return single ? [single] : [];
  }

  if (unmasked.flags !== FLAG_BATCHED) return [];

  const body = unmasked.body;
  const results: Array<Record<string, unknown>> = [];
  let offset = 0;
  while (offset < body.length) {
    if (offset + 4 > body.length) break;
    const len =
      (body[offset] |
        (body[offset + 1] << 8) |
        (body[offset + 2] << 16) |
        (body[offset + 3] << 24)) >>>
      0;
    offset += 4;
    if (offset + len > body.length) break;
    const sub = body.subarray(offset, offset + len);
    offset += len;
    const decoded = decodeSinglePayload(sub, inflateRaw);
    if (decoded) results.push(decoded);
  }
  return results;
}

const NON_HUNT_SCENARIOS = new Set([
  'main-city',
  'sandbox',
  'training-ground',
]);

function asFiniteNumber(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function asNonEmptyString(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const trimmed = v.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseEquipmentImbuements(rawItem: unknown, slot: string): HunteraEquipmentEntry | null {
  if (!rawItem || typeof rawItem !== 'object') return null;
  const item = rawItem as Record<string, unknown>;
  const name = asNonEmptyString(item.name) ?? slot;
  const rawImbs = Array.isArray(item.imbuements) ? item.imbuements : [];
  const imbuements: HunteraEquipmentEntry['imbuements'] = [];
  for (const imb of rawImbs) {
    if (!imb || typeof imb !== 'object') continue;
    const rec = imb as Record<string, unknown>;
    const imbName = asNonEmptyString(rec.name);
    if (!imbName) continue;
    imbuements.push({
      name: imbName,
      category: asNonEmptyString(rec.category) ?? '',
      tier: asFiniteNumber(rec.tier, 1),
      remainingMs: Math.max(0, asFiniteNumber(rec.remainingMs, 0)),
      totalMs: Math.max(1, asFiniteNumber(rec.totalMs, 1)),
    });
  }
  return { slot, name, imbuements };
}

function rebuildImbuementsList(ctx: HunteraReducerContext): HunteraImbuementSummary[] {
  const list: HunteraImbuementSummary[] = [];
  for (const entry of ctx.equipmentBySlot.values()) {
    for (const imb of entry.imbuements) {
      list.push({
        itemSlot: entry.slot,
        itemName: entry.name,
        name: imb.name,
        category: imb.category,
        tier: imb.tier,
        remainingMs: imb.remainingMs,
        totalMs: imb.totalMs,
      });
    }
  }
  list.sort((a, b) => a.remainingMs - b.remainingMs);
  return list;
}

function rebuildCurrentHuntMonsters(
  state: HunteraEcoProfileSnapshot,
  ctx: HunteraReducerContext,
): HunteraHuntMonsterProgress[] {
  if (!state.scenarioId) return [];
  const entry = ctx.catalogById.get(state.scenarioId);
  if (!entry) return [];
  const killsRequired = state.bestiary.killsRequired || 2500;
  return entry.monsters.map((monster) => ({
    name: monster.name,
    bestiaryId: monster.bestiaryId,
    kills: ctx.bestiaryKills[monster.bestiaryId] ?? 0,
    stage: ctx.bestiaryStages[monster.bestiaryId] ?? 0,
    killsRequired,
  }));
}

const SKILL_LABELS: ReadonlyArray<[string, string]> = [
  ['sword', 'Sword'],
  ['axe', 'Axe'],
  ['club', 'Club'],
  ['distance', 'Distance'],
  ['shielding', 'Shielding'],
  ['fist', 'Fist'],
  ['fishing', 'Fishing'],
];

function parseSlotItem(raw: unknown): HunteraSlotItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  const name = asNonEmptyString(rec.name);
  if (!name) return null;
  const itemId = asFiniteNumber(rec.itemId, 0);
  const count = Math.max(0, asFiniteNumber(rec.count, 1));
  const weight = Math.max(0, asFiniteNumber(rec.weight, 0));
  return { itemId, name, count, weight };
}

function refreshFreeCapacity(state: HunteraEcoProfileSnapshot, ctx: HunteraReducerContext): void {
  if (state.capacity === null || ctx.backpackSlots.length === 0) return;
  let worn = 0;
  for (const weight of ctx.equipmentWeights.values()) worn += weight;
  state.freeCapacity = Math.max(0, Math.round(state.capacity - state.backpack.carriedWeight - worn));
}

/** Weight of one equipped item, or nothing when the slot is empty. */
function setEquipmentWeight(ctx: HunteraReducerContext, slot: string, raw: unknown): void {
  const item = parseSlotItem(raw);
  if (item) ctx.equipmentWeights.set(slot, item.weight * Math.max(1, item.count));
  else ctx.equipmentWeights.delete(slot);
}

function rebuildInventorySummary(
  state: HunteraEcoProfileSnapshot,
  ctx: HunteraReducerContext,
): void {
  let usedSlots = 0;
  let carriedWeight = 0;
  for (const item of ctx.backpackSlots) {
    if (!item) continue;
    usedSlots += 1;
    carriedWeight += item.weight * Math.max(1, item.count);
  }
  const byKey = new Map<string, HunteraSupplySummary>();
  for (const item of ctx.satchelSlots) {
    if (!item || item.count <= 0) continue;
    carriedWeight += item.weight * item.count;
    const key = item.itemId > 0 ? String(item.itemId) : item.name.toLowerCase();
    const existing = byKey.get(key);
    if (existing) {
      existing.count += item.count;
    } else {
      byKey.set(key, { itemId: item.itemId, name: item.name, count: item.count });
    }
  }
  const supplies = [...byKey.values()].sort((a, b) => a.count - b.count || a.name.localeCompare(b.name));
  state.backpack = {
    usedSlots,
    totalSlots: ctx.backpackSlots.length,
    carriedWeight: Math.round(carriedWeight * 10) / 10,
  };
  refreshFreeCapacity(state, ctx);
  state.satchelSupplies = supplies.slice(0, 12);
}

function checkInventoryAlerts(
  state: HunteraEcoProfileSnapshot,
  ctx: HunteraReducerContext,
  triggered: HunteraAlertItem[],
  alertsConfig: HunteraEcoAlertsConfig,
  now: number,
): void {
  if (!alertsConfig.enabled || !state.isHunting) return;
  const charLabel = state.characterName || state.profileId;

  // Low supplies in satchel
  if (alertsConfig.lowSupplyThreshold > 0) {
    for (const sup of state.satchelSupplies) {
      const key = `low-supply:${sup.itemId || sup.name}`;
      if (sup.count > 0 && sup.count <= alertsConfig.lowSupplyThreshold) {
        pushAlert(
          state,
          ctx,
          triggered,
          key,
          'low-supplies',
          `Huntera · ${charLabel}`,
          L`Supply baixo: ${sup.name} (${sup.count} restantes).`,
          now,
        );
      } else if (sup.count > alertsConfig.lowSupplyThreshold + 10) {
        ctx.firedAlertKeys.delete(key);
      }
    }
  }

  if (state.freeCapacity !== null) {
    if (state.freeCapacity < LOW_CAPACITY) {
      const free = (state.freeCapacity / 100).toFixed(1);
      pushAlert(
        state,
        ctx,
        triggered,
        'capacity-low',
        'backpack-full',
        `Huntera · ${charLabel}`,
        L`Peso quase no limite: só ${free} oz livres.`,
        now,
      );
    } else if (state.freeCapacity > LOW_CAPACITY * 2) {
      ctx.firedAlertKeys.delete('capacity-low');
    }
  }

  // Backpack nearly full (>= 90% or <= 2 free slots when totalSlots >= 10)
  const { usedSlots, totalSlots } = state.backpack;
  if (totalSlots >= 10) {
    const freeSlots = totalSlots - usedSlots;
    const pct = (usedSlots / totalSlots) * 100;
    if (freeSlots <= 2 || pct >= 90) {
      pushAlert(
        state,
        ctx,
        triggered,
        'backpack-full',
        'backpack-full',
        `Huntera · ${charLabel}`,
        L`Mochila quase cheia: ${usedSlots}/${totalSlots} slots ocupados.`,
        now,
      );
    } else if (freeSlots >= 5 && pct < 80) {
      ctx.firedAlertKeys.delete('backpack-full');
    }
  }
}

function formatScenarioFallback(scenarioId: string): string {
  return scenarioId
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function pushAlert(
  state: HunteraEcoProfileSnapshot,
  ctx: HunteraReducerContext,
  alerts: HunteraAlertItem[],
  key: string,
  kind: HunteraAlertKind,
  title: string,
  message: string,
  now: number,
): void {
  if (ctx.firedAlertKeys.has(key)) return;
  ctx.firedAlertKeys.add(key);
  const item: HunteraAlertItem = {
    id: `${kind}-${now}-${Math.random().toString(36).slice(2, 6)}`,
    kind,
    title,
    message,
    timestamp: now,
  };
  alerts.push(item);
  state.recentAlerts = [item, ...state.recentAlerts].slice(0, 8);
}

const HUNT_END_REASONS = new Set<string>([
  'left',
  'died',
  'stamina',
  'session',
  'gold',
  'capacity',
  'party',
  'loggedOut',
] satisfies HunteraHuntEndReason[]);

function describeHuntEndReason(reason: HunteraHuntEndReason): string {
  switch (reason) {
    case 'left':
      return L`saiu da hunt`;
    case 'died':
      return L`morreu`;
    case 'stamina':
      return L`stamina acabou`;
    case 'session':
      return L`sessão grátis acabou`;
    case 'gold':
      return L`gold acabando`;
    case 'capacity':
      return L`capacidade/mochila cheia`;
    case 'party':
      return L`party voltou`;
    case 'loggedOut':
      return L`conexão caiu`;
  }
}

/** 20 oz: below this almost any drop is too heavy to pick up. */
const LOW_CAPACITY = 2_000;

/** Best guess from the last hunting telemetry, for accounts that get no server hunt report. */
function inferHuntEndReason(
  state: HunteraEcoProfileSnapshot,
  ctx: HunteraReducerContext,
): HunteraHuntEndReason | null {
  if (state.staminaMs !== null && state.staminaMs <= 5_000) return 'stamina';
  if (state.huntSessionRemainingMs !== null && state.huntSessionRemainingMs <= 5_000) return 'session';
  const { usedSlots, totalSlots } = state.backpack;
  const packFull = totalSlots > 0 && usedSlots >= totalSlots;
  const noCapacity = state.freeCapacity !== null && state.freeCapacity < LOW_CAPACITY;
  if (ctx.exitOnCapacity && (packFull || noCapacity)) return 'capacity';
  return null;
}

/** Recomputes the analyzer from locally tallied events when the server sends no analyzer. */
function refreshLocalAnalyzer(
  state: HunteraEcoProfileSnapshot,
  ctx: HunteraReducerContext,
  now: number,
): void {
  const local = ctx.localAnalyzer;
  if (ctx.serverAnalyzer || !state.isHunting || local.startedAt === null) return;
  const durationMs = Math.max(0, now - local.startedAt);
  // Rates over a few seconds are meaningless; wait for a minute of data.
  const hours = durationMs >= 60_000 ? durationMs / 3_600_000 : 0;
  const items = [...local.loot.values()].sort((a, b) => b.value - a.value);
  const lootValue = items.reduce((sum, item) => sum + item.value, 0);
  const xpPerHour = hours > 0 ? Math.round(local.experience / hours) : 0;
  state.analyzer = {
    source: 'local',
    startedAt: local.startedAt,
    durationMs,
    kills: local.kills,
    experience: local.experience,
    rawExperience: 0,
    xpPerHour,
    rawXpPerHour: 0,
    lootValue,
    waste: 0,
    balance: lootValue,
    profitPerHour: hours > 0 ? Math.round(lootValue / hours) : 0,
    topLoot: items.slice(0, 8).map((item) => ({ ...item })),
    topSupplies: [],
  };
  state.timeToLevelMs = computeTimeToLevelMs(state.experience, state.experienceNeeded, xpPerHour);
}

const COIN_VALUES: ReadonlyMap<number, number> = new Map([
  [3031, 1],
  [3035, 100],
  [3043, 10_000],
]);

/**
 * Pure state reducer applying a decoded Huntera server message to a profile's
 * Eco Mode telemetry snapshot, returning any newly triggered alerts.
 */
export function applyHunteraServerMessage(
  state: HunteraEcoProfileSnapshot,
  msg: Record<string, unknown>,
  ctx: HunteraReducerContext,
  alertsConfig: HunteraEcoAlertsConfig,
  now = Date.now(),
): HunteraAlertItem[] {
  const triggered: HunteraAlertItem[] = [];
  const type = typeof msg.type === 'string' ? msg.type : '';
  const charLabel = state.characterName || state.profileId;

  switch (type) {
    case 'welcome': {
      if (typeof msg.playerId === 'number') {
        if (state.playerId !== null && state.playerId !== msg.playerId) {
          // Another character: nothing from the previous one may leak into its alerts.
          state.isHunting = false;
          state.idle = null;
          ctx.seenInstance = false;
          ctx.seenInitialStats = false;
          ctx.firedAlertKeys.clear();
        }
        state.playerId = msg.playerId;
      }
      // A fresh login resends the full bestiary as a new baseline.
      ctx.bestiaryBaselineSeen = false;
      state.updatedAt = now;
      break;
    }

    case 'coins': {
      if (typeof msg.balance === 'number' && Number.isFinite(msg.balance) && msg.balance >= 0) {
        state.coins = Math.floor(msg.balance);
      }
      state.updatedAt = now;
      break;
    }

    case 'player-stats': {
      const prevLevel = state.level;
      state.health = asFiniteNumber(msg.health, state.health);
      state.maxHealth = asFiniteNumber(msg.maxHealth, state.maxHealth);
      state.mana = asFiniteNumber(msg.mana, state.mana);
      state.maxMana = asFiniteNumber(msg.maxMana, state.maxMana);
      state.manaShield = asFiniteNumber(msg.manaShield, state.manaShield);
      state.manaShieldMax = asFiniteNumber(msg.manaShieldMax, state.manaShieldMax);
      state.level = asFiniteNumber(msg.level, state.level ?? 1);
      state.experience = asFiniteNumber(msg.experience, state.experience);
      state.experienceNeeded = asFiniteNumber(msg.experienceNeeded, state.experienceNeeded);
      state.timeToLevelMs = computeTimeToLevelMs(
        state.experience,
        state.experienceNeeded,
        state.analyzer.xpPerHour,
      );
      if (typeof msg.capacity === 'number' && Number.isFinite(msg.capacity)) {
        state.capacity = Math.max(0, Math.round(msg.capacity));
        refreshFreeCapacity(state, ctx);
      }
      if (typeof msg.vocation === 'string' || msg.vocation === null) {
        state.vocation = msg.vocation;
      }
      if (typeof msg.staminaMs === 'number' && Number.isFinite(msg.staminaMs)) {
        state.staminaMs = Math.max(0, msg.staminaMs);
      }
      if (typeof msg.staminaDraining === 'boolean') {
        state.staminaDraining = msg.staminaDraining;
      }
      if (msg.huntSessionRemainingMs === null) {
        state.huntSessionRemainingMs = null;
      } else if (typeof msg.huntSessionRemainingMs === 'number') {
        state.huntSessionRemainingMs = Math.max(0, msg.huntSessionRemainingMs);
      }
      const levelBonus = asFiniteNumber(msg.levelBonusPercent, 0);
      const scrollBonus = asFiniteNumber(msg.scrollBonusPercent, 0);
      const guildBonus = asFiniteNumber(msg.guildBonusPercent, 0);
      const premBonus = asFiniteNumber(msg.premiumBonusPercent, 0);
      state.xpBonusPercent = Math.round(levelBonus + scrollBonus + guildBonus + premBonus);
      state.xpScrollMs =
        typeof msg.xpScrollMs === 'number' && Number.isFinite(msg.xpScrollMs)
          ? Math.max(0, msg.xpScrollMs)
          : null;

      // Parse Magic Level + combat skills when included
      const hasSkillsPayload =
        typeof msg.magicLevel === 'number' || (msg.skills && typeof msg.skills === 'object');
      if (hasSkillsPayload) {
        const parsedSkills: HunteraSkillSummary[] = [];
        if (typeof msg.magicLevel === 'number' && Number.isFinite(msg.magicLevel)) {
          const mp = Math.max(0, asFiniteNumber(msg.magicProgress, 0));
          const mpn = Math.max(0, asFiniteNumber(msg.magicProgressNeeded, 0));
          parsedSkills.push({
            id: 'magic',
            label: 'Magic',
            level: Math.floor(msg.magicLevel),
            bonus: Math.round(asFiniteNumber(msg.magicLevelBonus, 0)),
            progressPercent: mpn > 0 ? Math.min(100, Math.round((mp / mpn) * 100)) : 0,
          });
        }
        const rawSkills =
          msg.skills && typeof msg.skills === 'object'
            ? (msg.skills as Record<string, unknown>)
            : null;
        const rawBonuses =
          msg.skillBonuses && typeof msg.skillBonuses === 'object'
            ? (msg.skillBonuses as Record<string, unknown>)
            : null;
        const rawProg =
          msg.skillProgress && typeof msg.skillProgress === 'object'
            ? (msg.skillProgress as Record<string, unknown>)
            : null;
        const rawNeed =
          msg.skillProgressNeeded && typeof msg.skillProgressNeeded === 'object'
            ? (msg.skillProgressNeeded as Record<string, unknown>)
            : null;
        if (rawSkills) {
          for (const [id, label] of SKILL_LABELS) {
            const lvl = rawSkills[id];
            if (typeof lvl !== 'number' || !Number.isFinite(lvl)) continue;
            const p = Math.max(0, asFiniteNumber(rawProg?.[id], 0));
            const need = Math.max(0, asFiniteNumber(rawNeed?.[id], 0));
            parsedSkills.push({
              id,
              label,
              level: Math.floor(lvl),
              bonus: Math.round(asFiniteNumber(rawBonuses?.[id], 0)),
              progressPercent: need > 0 ? Math.min(100, Math.round((p / need) * 100)) : 0,
            });
          }
        }
        state.skills = parsedSkills;
      }

      if (Array.isArray(msg.statuses)) {
        const ids = new Set<string>();
        for (const s of msg.statuses) {
          if (s && typeof s === 'object' && typeof (s as { id?: unknown }).id === 'string') {
            ids.add((s as { id: string }).id);
          }
        }
        state.twitchBonuses = {
          loot: ids.has('twitch-loot'),
          follow: ids.has('twitch-follow'),
          stamina: ids.has('twitch-stamina'),
        };
      }
      state.updatedAt = now;

      if (
        ctx.seenInitialStats &&
        alertsConfig.enabled &&
        alertsConfig.notifyLevelUp &&
        prevLevel !== null &&
        state.level !== null &&
        state.level > prevLevel
      ) {
        pushAlert(
          state,
          ctx,
          triggered,
          `level-up:${state.level}`,
          'level-up',
          L`🎉 Huntera · ${charLabel} subiu para o Level ${state.level}!`,
          state.huntName
            ? L`Upou para o nível ${state.level} em ${state.huntName}.`
            : L`Upou para o nível ${state.level}.`,
          now,
        );
      }
      ctx.seenInitialStats = true;
      refreshLocalAnalyzer(state, ctx, now);

      if (alertsConfig.enabled && state.staminaMs !== null && state.isHunting) {
        const thresholdMs = alertsConfig.staminaThresholdMin * 60_000;
        if (state.staminaMs <= thresholdMs) {
          const mins = Math.ceil(state.staminaMs / 60_000);
          pushAlert(
            state,
            ctx,
            triggered,
            'low-stamina',
            'low-stamina',
            `Huntera · ${charLabel}`,
            L`Stamina baixa: ${mins} min restantes.`,
            now,
          );
        } else if (state.staminaMs > thresholdMs + 10 * 60_000) {
          ctx.firedAlertKeys.delete('low-stamina');
        }
      }
      break;
    }

    case 'player-vitals': {
      state.health = asFiniteNumber(msg.health, state.health);
      state.maxHealth = asFiniteNumber(msg.maxHealth, state.maxHealth);
      state.mana = asFiniteNumber(msg.mana, state.mana);
      state.maxMana = asFiniteNumber(msg.maxMana, state.maxMana);
      state.manaShield = asFiniteNumber(msg.manaShield, state.manaShield);
      state.manaShieldMax = asFiniteNumber(msg.manaShieldMax, state.manaShieldMax);
      if (typeof msg.experience === 'number') state.experience = msg.experience;
      if (typeof msg.experienceNeeded === 'number') state.experienceNeeded = msg.experienceNeeded;
      state.timeToLevelMs = computeTimeToLevelMs(
        state.experience,
        state.experienceNeeded,
        state.analyzer.xpPerHour,
      );
      state.updatedAt = now;
      break;
    }

    case 'hunt-catalog': {
      if (Array.isArray(msg.hunts)) {
        for (const raw of msg.hunts) {
          if (!raw || typeof raw !== 'object') continue;
          const rec = raw as Record<string, unknown>;
          const id = asNonEmptyString(rec.id);
          const name = asNonEmptyString(rec.name);
          if (!id || !name) continue;
          const monsters: Array<{ name: string; bestiaryId: string }> = [];
          if (Array.isArray(rec.monsters)) {
            for (const m of rec.monsters) {
              if (!m || typeof m !== 'object') continue;
              const mRec = m as Record<string, unknown>;
              const mName = asNonEmptyString(mRec.name);
              if (!mName) continue;
              monsters.push({
                name: mName,
                bestiaryId: asNonEmptyString(mRec.bestiaryId) ?? mName.toLowerCase(),
              });
            }
          }
          ctx.catalogById.set(id, { id, name, monsters });
        }
        if (state.scenarioId) {
          const hit = ctx.catalogById.get(state.scenarioId);
          if (hit) state.huntName = hit.name;
          state.bestiary.currentHuntMonsters = rebuildCurrentHuntMonsters(state, ctx);
        }
      }
      state.updatedAt = now;
      break;
    }

    case 'instance-enter': {
      const prevHunting = state.isHunting;
      const prevHuntName = state.huntName;
      const prevIdle = state.idle;
      const firstInstance = !ctx.seenInstance;
      ctx.seenInstance = true;
      const scenarioId = asNonEmptyString(msg.scenarioId);
      // The server moves a hunting character between instances of the same hunt (right after Eco
      // takes over the connection, for one); that is still one hunt.
      const sameHunt = prevHunting && scenarioId !== null && scenarioId === state.scenarioId;
      state.scenarioId = scenarioId;
      state.ambience = asNonEmptyString(msg.ambience);
      state.isHunting = Boolean(scenarioId && !NON_HUNT_SCENARIOS.has(scenarioId));
      if (scenarioId) {
        const hit = ctx.catalogById.get(scenarioId);
        state.huntName = hit?.name ?? formatScenarioFallback(scenarioId);
      } else {
        state.huntName = null;
      }
      state.bestiary.currentHuntMonsters = rebuildCurrentHuntMonsters(state, ctx);
      state.updatedAt = now;

      const officialReason = ctx.pendingEndReason;
      ctx.pendingEndReason = null;

      if (state.isHunting) {
        state.idle = null;
        ctx.firedAlertKeys.delete('idle');
        if (!sameHunt || ctx.localAnalyzer.startedAt === null) {
          ctx.localAnalyzer = createLocalAnalyzer(now);
          refreshLocalAnalyzer(state, ctx, now);
        }
        if (!sameHunt) ctx.firedAlertKeys.delete('capacity-low');
        // The inventory is only resent when it changes, so one filled in the city is checked here.
        checkInventoryAlerts(state, ctx, triggered, alertsConfig, now);
        break;
      }

      const place = scenarioId === 'training-ground' ? 'training' : 'city';
      if (!prevHunting && prevIdle) {
        // Revived after a death, or walked between city and training: keep the original story.
        state.idle = { ...prevIdle, place };
        break;
      }
      const reason = prevHunting ? (officialReason ?? inferHuntEndReason(state, ctx)) : null;
      state.idle = {
        place,
        since: now,
        huntName: prevHunting ? prevHuntName : null,
        reason,
        reasonConfirmed: reason !== null && officialReason !== null,
      };
      if (alertsConfig.enabled && (prevHunting || firstInstance)) {
        const where = place === 'training' ? L`está treinando` : L`voltou para a cidade`;
        const reasonText = reason ? describeHuntEndReason(reason) : '';
        const why = !reason
          ? ''
          : officialReason
            ? L` Motivo: ${reasonText}.`
            : L` Motivo provável: ${reasonText}.`;
        pushAlert(
          state,
          ctx,
          triggered,
          'idle',
          'hunt-stopped',
          L`🏠 Huntera · ${charLabel} parou de caçar`,
          prevHunting
            ? L`Caçada encerrada${prevHuntName ? ` (${prevHuntName})` : ''} — personagem ${where}.${why}`
            : place === 'training'
              ? L`Personagem está treinando, fora de hunt.`
              : L`Personagem está parado na cidade, fora de hunt.`,
          now,
        );
      }
      break;
    }

    case 'hunt-report': {
      // Sent at the end of a hunt (atExit) with the official reason; null for non-premium accounts.
      const report = msg.report as Record<string, unknown> | null | undefined;
      if (msg.atExit !== true || !report || typeof report !== 'object') break;
      const reason = asNonEmptyString(report.reason);
      // 'changed' / 'routed' go straight into another hunt.
      if (!reason || !HUNT_END_REASONS.has(reason)) break;
      if (state.idle) {
        state.idle.reason = reason as HunteraHuntEndReason;
        state.idle.reasonConfirmed = true;
        state.updatedAt = now;
      } else {
        ctx.pendingEndReason = reason as HunteraHuntEndReason;
      }
      break;
    }

    case 'hunt-exit-rules': {
      const rules = msg.rules as Record<string, unknown> | null | undefined;
      ctx.exitOnCapacity = rules?.outOfCapacity === true;
      break;
    }

    case 'item-values': {
      if (!Array.isArray(msg.npc)) break;
      ctx.npcValues.clear();
      for (const pair of msg.npc) {
        if (!Array.isArray(pair)) continue;
        const [itemId, value] = pair as unknown[];
        if (typeof itemId === 'number' && typeof value === 'number' && value >= 0) {
          ctx.npcValues.set(itemId, value);
        }
      }
      break;
    }

    case 'experience-gain': {
      if (msg.playerId !== state.playerId || !state.isHunting) break;
      ctx.localAnalyzer.experience += Math.max(0, asFiniteNumber(msg.value, 0));
      refreshLocalAnalyzer(state, ctx, now);
      state.updatedAt = now;
      break;
    }

    case 'loot-drop': {
      const item = parseSlotItem(msg.item);
      if (!item || item.count <= 0 || !state.isHunting) break;
      const unitValue = COIN_VALUES.get(item.itemId) ?? ctx.npcValues.get(item.itemId) ?? 0;
      const entry = ctx.localAnalyzer.loot.get(item.itemId) ?? {
        itemId: item.itemId,
        name: item.name,
        count: 0,
        value: 0,
      };
      entry.count += item.count;
      entry.value += item.count * unitValue;
      ctx.localAnalyzer.loot.set(item.itemId, entry);
      refreshLocalAnalyzer(state, ctx, now);
      state.updatedAt = now;
      if (
        !ctx.serverAnalyzer &&
        alertsConfig.enabled &&
        alertsConfig.rareLootMinValue > 0 &&
        unitValue >= alertsConfig.rareLootMinValue
      ) {
        pushAlert(
          state,
          ctx,
          triggered,
          `rare-loot:${item.itemId}:${entry.count}`,
          'rare-loot',
          L`💎 Loot raro · ${charLabel}`,
          `${item.count}× ${item.name} (${formatHunteraCompactNumber(unitValue)} gp/un.)`,
          now,
        );
      }
      break;
    }

    case 'hunt-analyzer-session': {
      // Sent to every account, but its clock only matches the totals of the premium analyzer.
      if (!ctx.serverAnalyzer) break;
      state.analyzer.startedAt = asFiniteNumber(msg.startedAt, state.analyzer.startedAt ?? now);
      state.analyzer.durationMs = Math.max(0, asFiniteNumber(msg.durationMs, state.analyzer.durationMs));
      state.updatedAt = now;
      break;
    }

    case 'hunt-analyzer-update': {
      const durationMs = Math.max(0, asFiniteNumber(msg.durationMs, 0));
      const experience = Math.max(0, asFiniteNumber(msg.experience, 0));
      const rawExperience = Math.max(0, asFiniteNumber(msg.rawExperience, 0));
      const lootValue = Math.max(0, asFiniteNumber(msg.lootValue, 0));
      const waste = Math.max(0, asFiniteNumber(msg.waste, 0));
      const balance = lootValue - waste;
      const hours = durationMs > 0 ? durationMs / 3_600_000 : 0;

      const parseItems = (raw: unknown, limit = 8): HunteraAnalyzerItem[] => {
        if (!Array.isArray(raw)) return [];
        const items: HunteraAnalyzerItem[] = [];
        for (const entry of raw) {
          if (!entry || typeof entry !== 'object') continue;
          const rec = entry as Record<string, unknown>;
          const name = asNonEmptyString(rec.name);
          if (!name) continue;
          items.push({
            itemId: asFiniteNumber(rec.itemId, 0),
            name,
            count: Math.max(0, asFiniteNumber(rec.count, 0)),
            value: Math.max(0, asFiniteNumber(rec.value, 0)),
          });
        }
        items.sort((a, b) => b.value - a.value);
        return items.slice(0, limit);
      };

      const allLoot = parseItems(msg.loot, 50);
      const topLoot = allLoot.slice(0, 8);
      const topSupplies = parseItems(msg.supplies, 8);
      const xpPerHour = hours > 0 ? Math.round(experience / hours) : 0;

      // Detect newly dropped rare loot items (unit value >= rareLootMinValue)
      if (
        ctx.seenInitialAnalyzer &&
        alertsConfig.enabled &&
        alertsConfig.rareLootMinValue > 0
      ) {
        for (const item of allLoot) {
          if (item.count <= 0) continue;
          const unitValue = item.value / item.count;
          const prevCount = ctx.seenLootCounts.get(item.itemId) ?? 0;
          if (item.count > prevCount && unitValue >= alertsConfig.rareLootMinValue) {
            const dropped = item.count - prevCount;
            pushAlert(
              state,
              ctx,
              triggered,
              `rare-loot:${item.itemId}:${item.count}`,
              'rare-loot',
              L`💎 Loot raro · ${charLabel}`,
              `${dropped}× ${item.name} (${formatHunteraCompactNumber(Math.round(unitValue))} gp/un.)`,
              now,
            );
          }
        }
      }
      ctx.seenLootCounts.clear();
      for (const item of allLoot) {
        ctx.seenLootCounts.set(item.itemId, item.count);
      }
      ctx.seenInitialAnalyzer = true;
      ctx.serverAnalyzer = true;

      state.analyzer = {
        source: 'server',
        startedAt: asFiniteNumber(msg.startedAt, state.analyzer.startedAt ?? now),
        durationMs,
        kills: Math.max(0, asFiniteNumber(msg.kills, 0)),
        experience,
        rawExperience,
        xpPerHour,
        rawXpPerHour: hours > 0 ? Math.round(rawExperience / hours) : 0,
        lootValue,
        waste,
        balance,
        profitPerHour: hours > 0 ? Math.round(balance / hours) : 0,
        topLoot,
        topSupplies,
      };
      state.timeToLevelMs = computeTimeToLevelMs(
        state.experience,
        state.experienceNeeded,
        xpPerHour,
      );
      state.updatedAt = now;
      break;
    }

    case 'player-died': {
      const killer = asNonEmptyString(msg.killer);
      state.health = 0;
      state.updatedAt = now;
      const alreadyDead = state.idle?.place === 'dead';
      // The server waits for a manual "revive" and sends no city instance until then.
      state.idle = {
        place: 'dead',
        since: alreadyDead && state.idle ? state.idle.since : now,
        huntName: state.isHunting ? state.huntName : (state.idle?.huntName ?? null),
        reason: 'died',
        reasonConfirmed: true,
      };
      state.isHunting = false;
      if (alertsConfig.enabled && !alreadyDead) {
        pushAlert(
          state,
          ctx,
          triggered,
          `death:${Math.floor(now / 15_000)}`,
          'death',
          L`☠ Huntera · ${charLabel} morreu!`,
          L`${killer ? L`Morto por ${killer}.` : L`Seu personagem morreu durante a caçada.`} Abra o jogo para reviver e voltar a caçar.`,
          now,
        );
      }
      break;
    }

    case 'prey-state': {
      const slots = Array.isArray(msg.slots) ? msg.slots : [];
      const parsed: HunteraPreySummary[] = [];
      slots.forEach((rawSlot, idx) => {
        if (!rawSlot || typeof rawSlot !== 'object') return;
        const slot = rawSlot as Record<string, unknown>;
        const stateStr = asNonEmptyString(slot.state) ?? 'locked';
        const monsterObj = slot.monster as Record<string, unknown> | undefined;
        const bonusObj = slot.bonus as Record<string, unknown> | undefined;
        const remainingMs = Math.max(0, asFiniteNumber(slot.remainingMs, 0));
        const totalMs = Math.max(0, asFiniteNumber(slot.totalMs, 0));
        const monsterName = asNonEmptyString(monsterObj?.name);

        parsed.push({
          slotIndex: idx,
          state: stateStr,
          monsterName,
          bonusType: asNonEmptyString(bonusObj?.type),
          stars: asFiniteNumber(bonusObj?.stars, 0),
          percent: asFiniteNumber(bonusObj?.percent, 0),
          remainingMs,
          totalMs,
        });

        if (alertsConfig.enabled && stateStr === 'active' && remainingMs > 0) {
          const thresholdMs = alertsConfig.preyThresholdMin * 60_000;
          const alertKey = `prey-ending:${idx}:${monsterName ?? idx}`;
          if (remainingMs <= thresholdMs) {
            const mins = Math.max(1, Math.ceil(remainingMs / 60_000));
            pushAlert(
              state,
              ctx,
              triggered,
              alertKey,
              'prey-ending',
              `Huntera · ${charLabel}`,
              L`Prey (${monsterName ?? `Slot ${idx + 1}`}) acabando: ${mins} min.`,
              now,
            );
          } else if (remainingMs > thresholdMs + 5 * 60_000) {
            ctx.firedAlertKeys.delete(alertKey);
          }
        }
      });
      state.preys = parsed;
      state.updatedAt = now;
      break;
    }

    case 'player-inventory': {
      ctx.equipmentBySlot.clear();
      ctx.equipmentWeights.clear();
      if (msg.equipment && typeof msg.equipment === 'object') {
        for (const [slot, item] of Object.entries(msg.equipment as Record<string, unknown>)) {
          const parsedItem = parseEquipmentImbuements(item, slot);
          setEquipmentWeight(ctx, slot, item);
          if (parsedItem) ctx.equipmentBySlot.set(slot, parsedItem);
        }
      }
      if (Array.isArray(msg.slots)) {
        ctx.backpackSlots = msg.slots.map((entry) => parseSlotItem(entry));
      }
      if (Array.isArray(msg.satchel)) {
        ctx.satchelSlots = msg.satchel.map((entry) => parseSlotItem(entry));
      }
      if (typeof msg.gold === 'number' && Number.isFinite(msg.gold)) {
        state.gold = Math.max(0, Math.floor(msg.gold));
      }
      state.imbuements = rebuildImbuementsList(ctx);
      rebuildInventorySummary(state, ctx);
      state.updatedAt = now;
      checkImbuementAlerts(state, ctx, triggered, alertsConfig, now);
      checkInventoryAlerts(state, ctx, triggered, alertsConfig, now);
      break;
    }

    case 'inventory-delta': {
      if (typeof msg.gold === 'number' && Number.isFinite(msg.gold)) {
        state.gold = Math.max(0, Math.floor(msg.gold));
      }
      if (typeof msg.slotCount === 'number' && Number.isInteger(msg.slotCount) && msg.slotCount >= 0) {
        while (ctx.backpackSlots.length < msg.slotCount) ctx.backpackSlots.push(null);
        if (ctx.backpackSlots.length > msg.slotCount) ctx.backpackSlots.length = msg.slotCount;
      }
      if (
        typeof msg.satchelCount === 'number' &&
        Number.isInteger(msg.satchelCount) &&
        msg.satchelCount >= 0
      ) {
        while (ctx.satchelSlots.length < msg.satchelCount) ctx.satchelSlots.push(null);
        if (ctx.satchelSlots.length > msg.satchelCount) ctx.satchelSlots.length = msg.satchelCount;
      }
      if (Array.isArray(msg.changes)) {
        let eqChanged = false;
        let invChanged = false;
        for (const ch of msg.changes) {
          if (!ch || typeof ch !== 'object') continue;
          const rec = ch as Record<string, unknown>;
          if (rec.container === 'equipment') {
            const slot = asNonEmptyString(rec.slot);
            if (!slot) continue;
            eqChanged = true;
            const parsedItem = parseEquipmentImbuements(rec.item, slot);
            setEquipmentWeight(ctx, slot, rec.item);
            if (parsedItem) ctx.equipmentBySlot.set(slot, parsedItem);
            else ctx.equipmentBySlot.delete(slot);
          } else if (rec.container === 'backpack') {
            const idx = asFiniteNumber(rec.index, -1);
            if (Number.isInteger(idx) && idx >= 0) {
              while (ctx.backpackSlots.length <= idx) ctx.backpackSlots.push(null);
              ctx.backpackSlots[idx] = parseSlotItem(rec.item);
              invChanged = true;
            }
          } else if (rec.container === 'satchel') {
            const idx = asFiniteNumber(rec.index, -1);
            if (Number.isInteger(idx) && idx >= 0) {
              while (ctx.satchelSlots.length <= idx) ctx.satchelSlots.push(null);
              ctx.satchelSlots[idx] = parseSlotItem(rec.item);
              invChanged = true;
            }
          }
        }
        if (eqChanged) {
          refreshFreeCapacity(state, ctx);
          state.imbuements = rebuildImbuementsList(ctx);
          checkImbuementAlerts(state, ctx, triggered, alertsConfig, now);
        }
        if (invChanged) {
          rebuildInventorySummary(state, ctx);
          checkInventoryAlerts(state, ctx, triggered, alertsConfig, now);
        }
      }
      state.updatedAt = now;
      break;
    }

    case 'bestiary-progress': {
      // First message after login is the full list; later ones carry only what changed.
      const isBaseline = !ctx.bestiaryBaselineSeen;
      if (isBaseline) {
        ctx.bestiaryKills = {};
        ctx.bestiaryStages = {};
        ctx.bestiaryBaselineSeen = true;
      }
      if (msg.kills && typeof msg.kills === 'object') {
        for (const [k, v] of Object.entries(msg.kills as Record<string, unknown>)) {
          if (typeof v !== 'number' || !Number.isFinite(v)) continue;
          if (!isBaseline && state.isHunting) {
            ctx.localAnalyzer.kills += Math.max(0, v - (ctx.bestiaryKills[k] ?? 0));
          }
          ctx.bestiaryKills[k] = v;
        }
      }
      if (msg.stages && typeof msg.stages === 'object') {
        for (const [k, v] of Object.entries(msg.stages as Record<string, unknown>)) {
          if (typeof v === 'number' && Number.isFinite(v)) ctx.bestiaryStages[k] = v;
        }
      }
      refreshLocalAnalyzer(state, ctx, now);
      state.bestiary = {
        completed: Math.max(0, asFiniteNumber(msg.completed, state.bestiary.completed)),
        total: Math.max(0, asFiniteNumber(msg.total, state.bestiary.total)),
        bonusPercent: Math.max(0, asFiniteNumber(msg.bonusPercent, state.bestiary.bonusPercent)),
        damagePercent: Math.max(0, asFiniteNumber(msg.damagePercent, state.bestiary.damagePercent)),
        killsRequired: Math.max(1, asFiniteNumber(msg.killsRequired, state.bestiary.killsRequired || 2500)),
        currentHuntMonsters: [],
      };
      state.bestiary.currentHuntMonsters = rebuildCurrentHuntMonsters(state, ctx);
      state.updatedAt = now;
      break;
    }

    case 'party-update': {
      const membersRaw = Array.isArray(msg.members) ? msg.members : [];
      const members: HunteraPartyMemberSummary[] = [];
      for (const m of membersRaw) {
        if (!m || typeof m !== 'object') continue;
        const rec = m as Record<string, unknown>;
        const name = asNonEmptyString(rec.name);
        if (!name) continue;
        members.push({
          id: asFiniteNumber(rec.id, 0),
          name,
          level: asFiniteNumber(rec.level, 1),
          vocation: asNonEmptyString(rec.vocation),
          healthPercent: Math.max(0, Math.min(100, asFiniteNumber(rec.healthPercent, 100))),
          manaPercent: Math.max(0, Math.min(100, asFiniteNumber(rec.manaPercent, 100))),
          dps: Math.max(0, asFiniteNumber(rec.dps, 0)),
          hps: Math.max(0, asFiniteNumber(rec.hps, 0)),
          damageTotal: Math.max(0, asFiniteNumber(rec.damageTotal, 0)),
          healTotal: Math.max(0, asFiniteNumber(rec.healTotal, 0)),
        });
      }
      members.sort((a, b) => b.dps - a.dps || b.damageTotal - a.damageTotal);
      state.party = {
        leaderId: typeof msg.leaderId === 'number' ? msg.leaderId : null,
        members,
      };
      state.updatedAt = now;
      break;
    }

    case 'hunt-route-run': {
      const run = msg.run as Record<string, unknown> | null | undefined;
      if (!run || typeof run !== 'object' || !Array.isArray(run.stops) || run.stops.length === 0) {
        state.huntRoute = null;
      } else {
        const stops: Array<{ huntId: string; name: string; tier: number }> = [];
        for (const rawStop of run.stops) {
          if (!rawStop || typeof rawStop !== 'object') continue;
          const rec = rawStop as Record<string, unknown>;
          const huntId = asNonEmptyString(rec.huntId);
          if (!huntId) continue;
          const hit = ctx.catalogById.get(huntId);
          stops.push({
            huntId,
            name: hit?.name ?? formatScenarioFallback(huntId),
            tier: Math.max(0, Math.floor(asFiniteNumber(rec.tier, 0))),
          });
        }
        state.huntRoute =
          stops.length > 0
            ? {
                stops,
                current: Math.max(0, Math.min(stops.length - 1, Math.floor(asFiniteNumber(run.current, 0)))),
                changing: run.changing === true,
                lapAt: Math.max(0, Math.floor(asFiniteNumber(run.lapAt, 0))),
                lapTotal: Math.max(0, Math.floor(asFiniteNumber(run.lapTotal, 0))),
                leader: asNonEmptyString(run.leader),
              }
            : null;
      }
      state.updatedAt = now;
      break;
    }

    case 'boss-route': {
      const route = msg.route as Record<string, unknown> | null | undefined;
      if (!route || typeof route !== 'object') {
        state.bossRoute = null;
      } else {
        const itinerary = Array.isArray(route.itinerary)
          ? route.itinerary.filter((s): s is string => typeof s === 'string')
          : [];
        state.bossRoute =
          itinerary.length > 0
            ? {
                itinerary,
                current: Math.max(0, asFiniteNumber(route.current, 0)),
                down: route.down === true,
              }
            : null;
      }
      state.updatedAt = now;
      break;
    }

    case 'twitch-state': {
      const linked = msg.linked === true;
      const broadcast = msg.broadcast === true;
      const following = msg.following === true;
      state.twitch = {
        available: msg.available === true,
        linked,
        broadcast,
        following,
        login: asNonEmptyString(msg.login),
        channel: asNonEmptyString(msg.channel) ?? HUNTERA_TWITCH_CHANNEL,
      };
      if (linked && broadcast) {
        state.twitchBonuses.loot = true;
      }
      if (linked && following) {
        state.twitchBonuses.follow = true;
      }
      state.updatedAt = now;
      break;
    }

    default:
      break;
  }

  return triggered;
}

function checkImbuementAlerts(
  state: HunteraEcoProfileSnapshot,
  ctx: HunteraReducerContext,
  triggered: HunteraAlertItem[],
  alertsConfig: HunteraEcoAlertsConfig,
  now: number,
): void {
  if (!alertsConfig.enabled) return;
  const thresholdMs = alertsConfig.imbuementThresholdMin * 60_000;
  const charLabel = state.characterName || state.profileId;

  for (const imb of state.imbuements) {
    const key = `imbuement:${imb.itemSlot}:${imb.name}`;
    if (imb.remainingMs > 0 && imb.remainingMs <= thresholdMs) {
      const mins = Math.max(1, Math.ceil(imb.remainingMs / 60_000));
      pushAlert(
        state,
        ctx,
        triggered,
        key,
        'imbuement-ending',
        `Huntera · ${charLabel}`,
        L`Imbuement ${imb.name} (${imb.itemName}) acabando: ${mins} min.`,
        now,
      );
    } else if (imb.remainingMs > thresholdMs + 5 * 60_000) {
      ctx.firedAlertKeys.delete(key);
    }
  }
}

export function formatHunteraCompactNumber(value: number): string {
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${sign}${(abs / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `${sign}${(abs / 1_000).toFixed(1)}k`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(2)}k`;
  return `${sign}${Math.round(abs)}`;
}

export function formatHunteraDurationMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) {
    return `${hours}h ${String(mins).padStart(2, '0')}m`;
  }
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}
