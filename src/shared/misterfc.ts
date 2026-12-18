import { L } from './messages';

export const MISTERFC_ORIGIN = 'https://misterfc.io';
export const MISTERFC_WS_URL = 'wss://misterfc.io/ws';
export const MISTERFC_PROTO_VERSION = 1;

/**
 * Strict allowlist of strictly read-only MisterFC `acao` RPC types.
 * No gameplay actions (matches, training, transfers, building, collecting) are ever sent.
 */
export const MISTERFC_READ_ONLY_ACTIONS = new Set([
  'club.state',
  'trial.state',
  'sede.state',
  'league.state',
] as const);

export type MisterFcReadOnlyAction = 'club.state' | 'trial.state' | 'sede.state' | 'league.state';

export type MisterFcEcoStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'auth-required'
  | 'superseded'
  | 'error';

export type MisterFcAlertKind =
  | 'training-done'
  | 'building-done'
  | 'trial-prospect'
  | 'maintenance-due';

export interface MisterFcTrainingSummary {
  athleteId: string;
  name: string;
  position: string;
  overall: number;
  endsAt: number;
}

export interface MisterFcBuildingSummary {
  id: string;
  level: number;
  targetLevel: number;
  readyAt: number | null;
}

export interface MisterFcTrialMatchSummary {
  result: 'v' | 'e' | 'd' | string;
  score: string;
  opponent: string;
}

export interface MisterFcAlertItem {
  id: string;
  kind: MisterFcAlertKind;
  title: string;
  message: string;
  timestamp: number;
}

export interface MisterFcEcoProfileSnapshot {
  profileId: string;
  enabled: boolean;
  status: MisterFcEcoStatus;
  errorMessage: string | null;
  latencyMs: number | null;
  updatedAt: number | null;
  playersOnline: number | null;
  roomName: string | null;
  clubName: string | null;
  clubTag: string | null;
  clubColor: string | null;
  division: string | null;
  federation: string | null;
  presidentName: string | null;
  presidentLevel: number | null;
  vip: boolean;
  wallet: {
    coins: number;
    diamonds: number;
    gems: number;
  };
  squad: {
    formation: string | null;
    starterAvg: number | null;
    totalAthletes: number;
    fusionsReady: number;
    staffCount: number;
  };
  training: {
    used: number;
    slots: number;
    active: MisterFcTrainingSummary[];
  };
  trial: {
    active: boolean;
    area: string | null;
    coins: number;
    prospectsCount: number;
    prospectNames: string[];
    recentMatches: MisterFcTrialMatchSummary[];
  };
  sede: {
    activeBuilding: MisterFcBuildingSummary | null;
    maintenanceCost: number;
    maintenancePaid: boolean;
    maintenanceSuspended: boolean;
    maintenanceDueAt: number | null;
  };
  league: {
    elo: number | null;
    wins: number;
    draws: number;
    losses: number;
    playedToday: number;
    dailyLimit: number;
  };
  recentAlerts: MisterFcAlertItem[];
}

export interface MisterFcEcoSnapshot {
  profiles: Record<string, MisterFcEcoProfileSnapshot>;
}

export function isMisterFcUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    return host === 'misterfc.io' || host.endsWith('.misterfc.io');
  } catch {
    return false;
  }
}

export function isMisterFcGame(game: { id: string; url: string } | undefined | null): boolean {
  if (!game) return false;
  return game.id === 'misterfc' || isMisterFcUrl(game.url);
}

export function createEmptyMisterFcProfileSnapshot(profileId: string): MisterFcEcoProfileSnapshot {
  return {
    profileId,
    enabled: false,
    status: 'idle',
    errorMessage: null,
    latencyMs: null,
    updatedAt: null,
    playersOnline: null,
    roomName: null,
    clubName: null,
    clubTag: null,
    clubColor: null,
    division: null,
    federation: null,
    presidentName: null,
    presidentLevel: null,
    vip: false,
    wallet: { coins: 0, diamonds: 0, gems: 0 },
    squad: {
      formation: null,
      starterAvg: null,
      totalAthletes: 0,
      fusionsReady: 0,
      staffCount: 0,
    },
    training: { used: 0, slots: 0, active: [] },
    trial: {
      active: false,
      area: null,
      coins: 0,
      prospectsCount: 0,
      prospectNames: [],
      recentMatches: [],
    },
    sede: {
      activeBuilding: null,
      maintenanceCost: 0,
      maintenancePaid: true,
      maintenanceSuspended: false,
      maintenanceDueAt: null,
    },
    league: {
      elo: null,
      wins: 0,
      draws: 0,
      losses: 0,
      playedToday: 0,
      dailyLimit: 0,
    },
    recentAlerts: [],
  };
}

function asNum(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function asStr(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function parseTimestampMs(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
    return v < 1e12 ? v * 1000 : v;
  }
  if (typeof v === 'string' && v.trim()) {
    const parsed = Date.parse(v);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function applyMisterFcWalletAndPresident(
  state: MisterFcEcoProfileSnapshot,
  payload: Record<string, unknown>,
): void {
  const carteira = asRecord(payload.carteira);
  if (carteira) {
    state.wallet = {
      coins: Math.max(0, Math.round(asNum(carteira.COIN, state.wallet.coins))),
      diamonds: Math.max(0, Math.round(asNum(carteira.DIAM, state.wallet.diamonds))),
      gems: Math.max(0, Math.round(asNum(carteira.GEM, state.wallet.gems))),
    };
  }
  const pres = asRecord(payload.presidente);
  if (pres) {
    state.presidentName = asStr(pres.nome) ?? state.presidentName;
    if (pres.nivel !== undefined) {
      state.presidentLevel = Math.max(1, Math.round(asNum(pres.nivel, 1)));
    }
  }
}

export function reduceMisterFcClubState(
  state: MisterFcEcoProfileSnapshot,
  raw: unknown,
): void {
  const rec = asRecord(raw);
  if (!rec) return;
  applyMisterFcWalletAndPresident(state, rec);

  const clube = asRecord(rec.clube);
  if (clube) {
    state.clubName = asStr(clube.nome) ?? state.clubName;
    state.clubTag = asStr(clube.sigla) ?? state.clubTag;
    state.clubColor = asStr(clube.cor1) ?? state.clubColor;
    state.federation = asStr(clube.federacao) ?? state.federation;
  }
  if (rec.divisao !== undefined && rec.divisao !== null) {
    state.division = String(rec.divisao);
  }
  if (typeof rec.vip === 'boolean') {
    state.vip = rec.vip;
  } else if (rec.vip && typeof rec.vip === 'object') {
    state.vip = Boolean((rec.vip as Record<string, unknown>).ativo ?? true);
  }

  const comissao = Array.isArray(rec.comissao) ? rec.comissao : [];
  const elenco = Array.isArray(rec.elenco) ? rec.elenco : [];
  const escalacao = asRecord(rec.escalacao);
  const titularIds = new Set<string>(
    Array.isArray(escalacao?.titulares)
      ? escalacao.titulares.map((id) => String(id))
      : [],
  );

  let starterSum = 0;
  let starterCount = 0;
  const activeTraining: MisterFcTrainingSummary[] = [];

  for (const item of elenco) {
    const a = asRecord(item);
    if (!a) continue;
    const id = String(a.id ?? '');
    const overall = asNum(a.forca ?? a.geral ?? a.nota, 0);
    if (titularIds.has(id) && overall > 0) {
      starterSum += overall;
      starterCount += 1;
    }
    const endsAt = parseTimestampMs(a.treinoAte ?? a.treino_ate);
    if (endsAt && endsAt > Date.now() - 60_000) {
      activeTraining.push({
        athleteId: id,
        name: asStr(a.nome) ?? L`Atleta`,
        position: asStr(a.pos ?? a.posicao) ?? '',
        overall: Math.round(overall),
        endsAt,
      });
    }
  }
  activeTraining.sort((a, b) => a.endsAt - b.endsAt);

  const fusao = asRecord(rec.fusao);
  const fusionsReady = asNum(fusao?.prontas ?? fusao?.total ?? rec.fusao, 0);

  state.squad = {
    formation: asStr(escalacao?.formacao) ?? state.squad.formation,
    starterAvg: starterCount > 0 ? Math.round((starterSum / starterCount) * 10) / 10 : state.squad.starterAvg,
    totalAthletes: elenco.length,
    fusionsReady: Math.max(0, Math.round(fusionsReady)),
    staffCount: comissao.length,
  };

  state.training = {
    used: Math.max(activeTraining.length, Math.round(asNum(rec.treinoEmUso, activeTraining.length))),
    slots: Math.max(1, Math.round(asNum(rec.treinoVagas, state.vip ? 5 : 2))),
    active: activeTraining,
  };
  state.updatedAt = Date.now();
}

export function reduceMisterFcTrialState(
  state: MisterFcEcoProfileSnapshot,
  raw: unknown,
): void {
  const rec = asRecord(raw);
  if (!rec) return;
  applyMisterFcWalletAndPresident(state, rec);

  const ativa = asRecord(rec.ativa);
  const revelados = Array.isArray(rec.revelados) ? rec.revelados : [];
  const ultimos = Array.isArray(rec.ultimos) ? rec.ultimos : [];

  const prospectNames: string[] = [];
  for (const item of revelados.slice(0, 24)) {
    const f = asRecord(item);
    const atleta = asRecord(f?.atleta);
    const nome = asStr(atleta?.nome) ?? asStr(f?.nome);
    if (nome) {
      const ovr = asNum(atleta?.geral ?? f?.geral, 0);
      prospectNames.push(ovr > 0 ? `${nome} (${Math.round(ovr)})` : nome);
    }
  }

  const recentMatches: MisterFcTrialMatchSummary[] = [];
  for (const item of ultimos.slice(0, 5)) {
    const m = asRecord(item);
    if (!m) continue;
    const placarArr = Array.isArray(m.placar) ? m.placar : [];
    const score =
      placarArr.length >= 2 ? `${placarArr[0]}×${placarArr[1]}` : asStr(m.placar) ?? '—';
    recentMatches.push({
      result: asStr(m.res) ?? 'e',
      score,
      opponent: asStr(m.adv) ?? L`Adversário`,
    });
  }

  state.trial = {
    active: Boolean(ativa),
    area: ativa ? asStr(ativa.nome ?? ativa.area) ?? String(ativa.area ?? L`Várzea`) : null,
    coins: ativa ? Math.max(0, Math.round(asNum(ativa.coins, 0))) : 0,
    prospectsCount: revelados.length,
    prospectNames,
    recentMatches,
  };
  state.updatedAt = Date.now();
}

export function reduceMisterFcSedeState(
  state: MisterFcEcoProfileSnapshot,
  raw: unknown,
): void {
  const rec = asRecord(raw);
  if (!rec) return;
  applyMisterFcWalletAndPresident(state, rec);

  const predios = Array.isArray(rec.predios) ? rec.predios : [];
  let activeBuilding: MisterFcBuildingSummary | null = null;
  for (const item of predios) {
    const p = asRecord(item);
    if (!p) continue;
    const alvo = asNum(p.alvo, 0);
    if (alvo > 0) {
      activeBuilding = {
        id: asStr(p.id) ?? 'obra',
        level: Math.max(0, Math.round(asNum(p.nivel, 0))),
        targetLevel: Math.round(alvo),
        readyAt: parseTimestampMs(p.pronto),
      };
      break;
    }
  }

  const manut = asRecord(rec.manutencao);
  state.sede = {
    activeBuilding,
    maintenanceCost: Math.max(0, Math.round(asNum(manut?.custo, 0))),
    maintenancePaid: manut ? Boolean(manut.paga) : true,
    maintenanceSuspended: manut ? Boolean(manut.suspensa) : false,
    maintenanceDueAt: parseTimestampMs(manut?.vence),
  };
  state.updatedAt = Date.now();
}

export function reduceMisterFcLeagueState(
  state: MisterFcEcoProfileSnapshot,
  raw: unknown,
): void {
  const rec = asRecord(raw);
  if (!rec) return;
  const liga = asRecord(rec.liga);
  if (!liga) return;
  state.league = {
    elo: liga.elo !== undefined ? Math.round(asNum(liga.elo, 0)) : state.league.elo,
    wins: Math.max(0, Math.round(asNum(liga.v, 0))),
    draws: Math.max(0, Math.round(asNum(liga.e, 0))),
    losses: Math.max(0, Math.round(asNum(liga.d, 0))),
    playedToday: Math.max(0, Math.round(asNum(liga.hoje, 0))),
    dailyLimit: Math.max(0, Math.round(asNum(rec.limite, 0))),
  };
  state.updatedAt = Date.now();
}

export function detectMisterFcAlerts(
  prev: MisterFcEcoProfileSnapshot,
  next: MisterFcEcoProfileSnapshot,
  now = Date.now(),
): MisterFcAlertItem[] {
  const alerts: MisterFcAlertItem[] = [];
  const tag = next.clubName ? `[${next.clubName}]` : '[MisterFC]';

  // 1. Training finished: athlete was training in prev and is no longer in next
  if (prev.updatedAt !== null && prev.training.active.length > 0) {
    const nextIds = new Set(next.training.active.map((a) => a.athleteId));
    for (const old of prev.training.active) {
      if (!nextIds.has(old.athleteId)) {
        alerts.push({
          id: `tr:${old.athleteId}:${now}`,
          kind: 'training-done',
          title: L`🏋️ Treino concluído ${tag}`,
          message: L`${old.name} terminou o treino no CT!`,
          timestamp: now,
        });
      }
    }
  }

  // 2. Building finished
  if (prev.updatedAt !== null && prev.sede.activeBuilding && !next.sede.activeBuilding) {
    alerts.push({
      id: `bld:${prev.sede.activeBuilding.id}:${now}`,
      kind: 'building-done',
      title: L`🏗️ Obra concluída ${tag}`,
      message: L`${prev.sede.activeBuilding.id} chegou ao nível ${prev.sede.activeBuilding.targetLevel}!`,
      timestamp: now,
    });
  }

  // 3. New revealed prospect in Várzea / Peneira
  if (prev.updatedAt !== null && next.trial.prospectsCount > prev.trial.prospectsCount) {
    const newest = next.trial.prospectNames[0] ?? L`Novo atleta`;
    alerts.push({
      id: `prosp:${next.trial.prospectsCount}:${now}`,
      kind: 'trial-prospect',
      title: L`⭐ Atleta revelado ${tag}`,
      message: L`${newest} aguardando proposta na várzea (${next.trial.prospectsCount} na lista).`,
      timestamp: now,
    });
  }

  // 4. Maintenance became suspended
  if (prev.updatedAt !== null && !prev.sede.maintenanceSuspended && next.sede.maintenanceSuspended) {
    alerts.push({
      id: `maint:${now}`,
      kind: 'maintenance-due',
      title: L`⚠️ Manutenção suspensa ${tag}`,
      message: L`A manutenção da sede (${next.sede.maintenanceCost} Coins) venceu e precisa ser paga.`,
      timestamp: now,
    });
  }

  return alerts;
}
