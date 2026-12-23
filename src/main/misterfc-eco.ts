import { Notification, type BaseWindow } from 'electron';
import {
  createEmptyMisterFcProfileSnapshot,
  detectMisterFcAlerts,
  MISTERFC_ORIGIN,
  MISTERFC_PROTO_VERSION,
  MISTERFC_READ_ONLY_ACTIONS,
  MISTERFC_WS_URL,
  reduceMisterFcClubState,
  reduceMisterFcLeagueState,
  reduceMisterFcSedeState,
  reduceMisterFcTrialState,
  type MisterFcAlertItem,
  type MisterFcEcoProfileSnapshot,
  type MisterFcEcoSnapshot,
  type MisterFcReadOnlyAction,
} from '../shared/misterfc';
import type { ProfileConfig } from '../shared/types';
import { getCleanChromeUserAgent, getProfileSession } from './sessions';
import { L } from '../shared/messages';

interface PendingAction {
  resolve: (data: unknown) => void;
  reject: (code: string) => void;
  timer: NodeJS.Timeout;
}

interface MisterFcSession {
  profileId: string;
  state: MisterFcEcoProfileSnapshot;
  socket: WebSocket | null;
  pingTimer: NodeJS.Timeout | null;
  pollTimer: NodeJS.Timeout | null;
  reconnectTimer: NodeJS.Timeout | null;
  reconnectAttempts: number;
  pingSeq: number;
  lastPingSentAt: number;
  actionSeq: number;
  pendingActions: Map<string, PendingAction>;
  stoppedReason: string | null;
  generation: number;
  disposed: boolean;
}

const PING_INTERVAL_MS = 25_000;
const POLL_INTERVAL_MS = 30_000;
const ACTION_TIMEOUT_MS = 10_000;
const RECONNECT_BASE_MS = 3_000;
const RECONNECT_MAX_MS = 45_000;
const MAX_RECENT_ALERTS = 12;

export class MisterFcEcoManager {
  private readonly sessions = new Map<string, MisterFcSession>();
  private emitPending = false;
  private disposed = false;

  constructor(
    private readonly window: BaseWindow,
    private readonly getProfiles: () => ProfileConfig[],
    private readonly onStateChange: () => void,
    private readonly onFocusProfile?: (profileId: string) => void,
    private readonly onDiscordNotice?: (title: string, description: string) => Promise<void>,
  ) {}

  get snapshot(): MisterFcEcoSnapshot {
    const profiles: Record<string, MisterFcEcoProfileSnapshot> = {};
    for (const [id, session] of this.sessions) {
      profiles[id] = {
        ...session.state,
        wallet: { ...session.state.wallet },
        squad: { ...session.state.squad },
        training: {
          ...session.state.training,
          active: session.state.training.active.map((a) => ({ ...a })),
        },
        trial: {
          ...session.state.trial,
          prospectNames: [...session.state.trial.prospectNames],
          recentMatches: session.state.trial.recentMatches.map((m) => ({ ...m })),
        },
        sede: {
          ...session.state.sede,
          activeBuilding: session.state.sede.activeBuilding
            ? { ...session.state.sede.activeBuilding }
            : null,
        },
        league: { ...session.state.league },
        recentAlerts: session.state.recentAlerts.map((a) => ({ ...a })),
      };
    }
    return { profiles };
  }

  isEcoEnabled(profileId: string): boolean {
    return this.sessions.get(profileId)?.state.enabled === true;
  }

  async enableEco(profileId: string): Promise<void> {
    const profile = this.getProfiles().find((p) => p.id === profileId);
    if (!profile) throw new Error(L`Perfil não encontrado`);

    let session = this.sessions.get(profileId);
    if (!session) {
      session = this.createSession(profileId);
      this.sessions.set(profileId, session);
    }
    if (session.state.enabled && session.socket) {
      await this.refreshReadOnlyStates(session);
      this.emitNow();
      return;
    }

    session.disposed = false;
    session.stoppedReason = null;
    session.state.enabled = true;
    session.state.errorMessage = null;
    session.reconnectAttempts = 0;
    const gen = ++session.generation;
    this.emitNow();
    await this.connectSession(session, profile, gen);
  }

  disableEco(profileId: string): void {
    const session = this.sessions.get(profileId);
    if (!session) return;
    session.generation += 1;
    session.state.enabled = false;
    session.state.status = 'idle';
    session.state.errorMessage = null;
    session.state.latencyMs = null;
    this.closeSocketOnly(session);
    this.emitNow();
  }

  async reconnect(profileId: string): Promise<void> {
    const profile = this.getProfiles().find((p) => p.id === profileId);
    if (!profile) throw new Error(L`Perfil não encontrado`);
    const session = this.sessions.get(profileId);
    if (!session || !session.state.enabled) {
      await this.enableEco(profileId);
      return;
    }
    session.stoppedReason = null;
    session.reconnectAttempts = 0;
    const gen = ++session.generation;
    this.closeSocketOnly(session);
    await this.connectSession(session, profile, gen);
  }

  pruneRemovedProfiles(validProfileIds: Set<string>): void {
    let changed = false;
    for (const [profileId, session] of [...this.sessions]) {
      if (!validProfileIds.has(profileId)) {
        session.disposed = true;
        session.generation += 1;
        this.closeSocketOnly(session);
        this.sessions.delete(profileId);
        changed = true;
      }
    }
    if (changed) this.emitNow();
  }

  dispose(): void {
    this.disposed = true;
    for (const session of this.sessions.values()) {
      session.disposed = true;
      session.generation += 1;
      this.closeSocketOnly(session);
    }
    this.sessions.clear();
  }

  private createSession(profileId: string): MisterFcSession {
    return {
      profileId,
      state: createEmptyMisterFcProfileSnapshot(profileId),
      socket: null,
      pingTimer: null,
      pollTimer: null,
      reconnectTimer: null,
      reconnectAttempts: 0,
      pingSeq: 0,
      lastPingSentAt: 0,
      actionSeq: 0,
      pendingActions: new Map(),
      stoppedReason: null,
      generation: 0,
      disposed: false,
    };
  }

  private emitNow(): void {
    if (this.disposed) return;
    this.onStateChange();
  }

  private emitSoon(): void {
    if (this.disposed || this.emitPending) return;
    this.emitPending = true;
    setTimeout(() => {
      this.emitPending = false;
      if (!this.disposed) this.onStateChange();
    }, 150);
  }

  private async readCookieHeader(profile: ProfileConfig): Promise<string> {
    const profileSession = getProfileSession(profile);
    const cookies = await profileSession.cookies.get({ url: MISTERFC_ORIGIN });
    return cookies.map((c) => `${c.name}=${c.value}`).join('; ');
  }

  private async connectSession(
    session: MisterFcSession,
    profile: ProfileConfig,
    gen: number,
  ): Promise<void> {
    if (session.generation !== gen || session.disposed || !session.state.enabled) return;

    session.state.status = 'connecting';
    session.state.errorMessage = null;
    this.emitNow();

    try {
      const cookieHeader = await this.readCookieHeader(profile);
      if (session.generation !== gen || session.disposed || !session.state.enabled) return;

      if (!cookieHeader) {
        session.state.status = 'auth-required';
        session.state.errorMessage = L`Faça login no MisterFC pelo navegador do jogo antes de ativar o Modo Eco.`;
        this.emitNow();
        return;
      }

      const headers: Record<string, string> = {
        Origin: MISTERFC_ORIGIN,
        Cookie: cookieHeader,
        'User-Agent': getCleanChromeUserAgent(),
      };

      const WebSocketCtor = globalThis.WebSocket as unknown as new (
        url: string,
        options?: { headers?: Record<string, string> },
      ) => WebSocket;
      const ws = new WebSocketCtor(MISTERFC_WS_URL, { headers });
      session.socket = ws;

      ws.addEventListener('open', () => {
        if (session.generation !== gen || session.socket !== ws) {
          ws.close();
          return;
        }
        try {
          ws.send(
            JSON.stringify({
              t: 'hello',
              v: MISTERFC_PROTO_VERSION,
              idioma: 'pt-BR',
              nick: '',
            }),
          );
        } catch {
          // ignore
        }
      });

      ws.addEventListener('message', (event) => {
        if (session.generation !== gen || session.socket !== ws) return;
        const text = typeof event.data === 'string' ? event.data : '';
        if (!text) return;
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(text) as Record<string, unknown>;
        } catch {
          return;
        }
        this.handleMessage(session, ws, msg, gen);
      });

      ws.addEventListener('error', () => {
        // close event handles reconnect
      });

      ws.addEventListener('close', () => {
        // A late end of an old connection must not touch what the new one started.
        if (session.socket !== ws) return;
        session.socket = null;
        this.clearTimersAndPending(session);
        if (session.generation !== gen || session.disposed || !session.state.enabled) return;
        session.state.latencyMs = null;

        if (session.stoppedReason === 'erro.outra_aba') {
          session.state.status = 'superseded';
          session.state.errorMessage = L`Esta conta conectou em outra aba ou navegador.`;
          this.emitNow();
          return;
        }
        if (session.stoppedReason === 'erro.login' || session.stoppedReason === 'auth-required') {
          session.state.status = 'auth-required';
          session.state.errorMessage = L`Sessão expirada — abra o navegador do jogo para fazer login novamente.`;
          this.emitNow();
          return;
        }
        if (session.stoppedReason) {
          session.state.status = 'error';
          session.state.errorMessage = L`Desconectado (${session.stoppedReason}).`;
          this.emitNow();
          return;
        }

        session.state.status = 'connecting';
        session.state.errorMessage = L`Reconectando ao MisterFC...`;
        this.emitNow();

        const delay = Math.min(
          RECONNECT_MAX_MS,
          RECONNECT_BASE_MS * Math.pow(1.6, session.reconnectAttempts),
        );
        session.reconnectAttempts += 1;
        session.reconnectTimer = setTimeout(() => {
          session.reconnectTimer = null;
          if (session.generation !== gen || session.disposed || !session.state.enabled) return;
          const currentProfile = this.getProfiles().find((p) => p.id === session.profileId);
          if (currentProfile) {
            void this.connectSession(session, currentProfile, gen);
          }
        }, delay);
      });
    } catch (error) {
      if (session.generation !== gen || session.disposed) return;
      session.state.status = 'error';
      session.state.errorMessage =
        error instanceof Error ? error.message : L`Erro ao conectar no MisterFC.`;
      this.emitNow();
    }
  }

  private handleMessage(
    session: MisterFcSession,
    ws: WebSocket,
    msg: Record<string, unknown>,
    gen: number,
  ): void {
    const type = typeof msg.t === 'string' ? msg.t : '';

    if (type === 'acao.ok' || type === 'acao.erro') {
      const id = type === 'acao.ok' ? String(msg.id ?? '') : String(msg.ref ?? '');
      const pending = session.pendingActions.get(id);
      if (pending) {
        session.pendingActions.delete(id);
        clearTimeout(pending.timer);
        if (type === 'acao.ok') {
          pending.resolve(msg.dados);
        } else {
          pending.reject(typeof msg.cod === 'string' ? msg.cod : 'erro.interno');
        }
      }
      return;
    }

    if (type === 'pong') {
      if (session.lastPingSentAt > 0) {
        session.state.latencyMs = Math.max(1, Date.now() - session.lastPingSentAt);
        this.emitSoon();
      }
      return;
    }

    if (type === 'resumo') {
      const online = Number(msg.online);
      if (Number.isFinite(online) && online >= 0) {
        session.state.playersOnline = Math.round(online);
        this.emitSoon();
      }
      return;
    }

    if (type === 'erro') {
      const cod = typeof msg.cod === 'string' ? msg.cod : 'erro';
      if (
        cod === 'erro.outra_aba' ||
        cod === 'erro.login' ||
        cod === 'erro.versao' ||
        cod === 'conta.excluida' ||
        cod === 'auth.banido'
      ) {
        session.stoppedReason = cod;
      }
      return;
    }

    if (type === 'bemvindo') {
      const myId = typeof msg.id === 'string' ? msg.id : '';
      if (!myId.startsWith('j')) {
        session.stoppedReason = 'auth-required';
        try {
          ws.close();
        } catch {
          // ignore
        }
        return;
      }

      session.reconnectAttempts = 0;
      session.state.status = 'connected';
      session.state.errorMessage = null;
      session.state.roomName = typeof msg.sala === 'string' ? msg.sala : null;
      this.emitNow();

      // Send initial read-only telemetry fetch + start periodic read-only polling & ping
      void this.refreshReadOnlyStates(session);

      if (session.pingTimer) clearInterval(session.pingTimer);
      session.pingTimer = setInterval(() => {
        if (session.generation !== gen || ws.readyState !== 1) return;
        try {
          session.pingSeq += 1;
          session.lastPingSentAt = Date.now();
          ws.send(JSON.stringify({ t: 'ping', n: session.pingSeq }));
        } catch {
          // ignore
        }
      }, PING_INTERVAL_MS);

      if (session.pollTimer) clearInterval(session.pollTimer);
      session.pollTimer = setInterval(() => {
        if (session.generation !== gen || ws.readyState !== 1) return;
        void this.refreshReadOnlyStates(session);
      }, POLL_INTERVAL_MS);
    }
  }

  private sendReadOnlyAction(
    session: MisterFcSession,
    tipo: MisterFcReadOnlyAction,
  ): Promise<unknown> {
    if (!MISTERFC_READ_ONLY_ACTIONS.has(tipo)) {
      return Promise.reject(new Error(L`Ação bloqueada no modo somente leitura`));
    }
    const ws = session.socket;
    if (!ws || ws.readyState !== 1) {
      return Promise.reject(new Error(L`Socket desconectado`));
    }
    return new Promise((resolve, reject) => {
      const id = `a${++session.actionSeq}`;
      const timer = setTimeout(() => {
        session.pendingActions.delete(id);
        reject('timeout');
      }, ACTION_TIMEOUT_MS);
      session.pendingActions.set(id, { resolve, reject, timer });
      try {
        ws.send(JSON.stringify({ t: 'acao', id, tipo }));
      } catch {
        clearTimeout(timer);
        session.pendingActions.delete(id);
        reject('send-error');
      }
    });
  }

  private async refreshReadOnlyStates(session: MisterFcSession): Promise<void> {
    if (!session.socket || session.socket.readyState !== 1) return;

    const prevSnapshot: MisterFcEcoProfileSnapshot = {
      ...session.state,
      training: {
        ...session.state.training,
        active: session.state.training.active.map((a) => ({ ...a })),
      },
      trial: {
        ...session.state.trial,
        prospectNames: [...session.state.trial.prospectNames],
        recentMatches: session.state.trial.recentMatches.map((m) => ({ ...m })),
      },
      sede: {
        ...session.state.sede,
        activeBuilding: session.state.sede.activeBuilding
          ? { ...session.state.sede.activeBuilding }
          : null,
      },
    };

    const [clubRes, trialRes, sedeRes, leagueRes] = await Promise.allSettled([
      this.sendReadOnlyAction(session, 'club.state'),
      this.sendReadOnlyAction(session, 'trial.state'),
      this.sendReadOnlyAction(session, 'sede.state'),
      this.sendReadOnlyAction(session, 'league.state'),
    ]);

    if (clubRes.status === 'fulfilled') reduceMisterFcClubState(session.state, clubRes.value);
    if (trialRes.status === 'fulfilled') reduceMisterFcTrialState(session.state, trialRes.value);
    if (sedeRes.status === 'fulfilled') reduceMisterFcSedeState(session.state, sedeRes.value);
    if (leagueRes.status === 'fulfilled') reduceMisterFcLeagueState(session.state, leagueRes.value);

    const newAlerts = detectMisterFcAlerts(prevSnapshot, session.state);
    if (newAlerts.length > 0) {
      session.state.recentAlerts = [
        ...newAlerts,
        ...session.state.recentAlerts,
      ].slice(0, MAX_RECENT_ALERTS);
      this.dispatchAlerts(session.profileId, newAlerts);
    }

    this.emitNow();
  }

  private dispatchAlerts(profileId: string, alerts: MisterFcAlertItem[]): void {
    if (Notification.isSupported()) {
      for (const alert of alerts) {
        try {
          const n = new Notification({
            title: alert.title,
            body: alert.message,
            silent: false,
          });
          n.on('click', () => {
            if (!this.window.isDestroyed()) {
              if (!this.window.isVisible()) this.window.show();
              if (this.window.isMinimized()) this.window.restore();
              this.window.focus();
            }
            this.onFocusProfile?.(profileId);
          });
          n.show();
        } catch {
          // ignore notification backend errors
        }
      }
    }
    if (this.onDiscordNotice) {
      for (const alert of alerts) {
        void this.onDiscordNotice(alert.title, alert.message);
      }
    }
  }

  private clearTimersAndPending(session: MisterFcSession): void {
    if (session.pingTimer) {
      clearInterval(session.pingTimer);
      session.pingTimer = null;
    }
    if (session.pollTimer) {
      clearInterval(session.pollTimer);
      session.pollTimer = null;
    }
    if (session.reconnectTimer) {
      clearTimeout(session.reconnectTimer);
      session.reconnectTimer = null;
    }
    for (const pending of session.pendingActions.values()) {
      clearTimeout(pending.timer);
      pending.reject('closed');
    }
    session.pendingActions.clear();
  }

  private closeSocketOnly(session: MisterFcSession): void {
    this.clearTimersAndPending(session);
    if (session.socket) {
      try {
        session.socket.close();
      } catch {
        // ignore
      }
      session.socket = null;
    }
  }
}
