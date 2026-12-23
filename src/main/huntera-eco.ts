import * as zlib from 'node:zlib';
import { BaseWindow, Notification } from 'electron';
import {
  applyHunteraServerMessage,
  buildHunteraDigestEmbed,
  createDefaultHunteraAlertsConfig,
  createEmptyHunteraProfileSnapshot,
  createHunteraReducerContext,
  decodeHunteraServerFrames,
  encodeHunteraClientFrame,
  formatHunteraCompactNumber,
  formatHunteraDurationMs,
  HUNTERA_CLIENT_VERSION,
  HUNTERA_ORIGIN,
  isValidDiscordWebhookUrl,
  normalizeHunteraAlertsConfig,
  type HunteraAlertItem,
  type HunteraAlertKind,
  type HunteraCharacterId,
  type HunteraCharacterSummary,
  type HunteraEcoAlertsConfig,
  type HunteraEcoProfileSnapshot,
  type HunteraEcoSnapshot,
  type HunteraReducerContext,
} from '../shared/huntera';
import type { ProfileConfig } from '../shared/types';
import { getProfileSession } from './sessions';
import { L } from '../shared/messages';

const PING_INTERVAL_MS = 5_000;
const RECONNECT_BASE_MS = 3_500;
const RECONNECT_MAX_MS = 30_000;
const SUPERSEDED_CLOSE_CODES = new Set([4000, 4001, 4002]);
const EMIT_THROTTLE_MS = 650;
/** The server answers every 5s ping; silence this long means a dead socket. */
const SILENT_SOCKET_MS = 25_000;
const CONNECTION_LOST_ALERT_MS = 60_000;

interface EcoSession {
  profileId: string;
  state: HunteraEcoProfileSnapshot;
  ctx: HunteraReducerContext;
  socket: WebSocket | null;
  pingTimer: NodeJS.Timeout | null;
  reconnectTimer: NodeJS.Timeout | null;
  reconnectAttempts: number;
  lostTimer: NodeJS.Timeout | null;
  everConnected: boolean;
  generation: number;
  disposed: boolean;
}

const inflateRaw = (bytes: Uint8Array): Uint8Array => zlib.inflateRawSync(bytes);

function parseCharactersPayload(raw: unknown): HunteraCharacterSummary[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { characters?: unknown }).characters)
      ? ((raw as { characters: unknown[] }).characters)
      : [];

  const result: HunteraCharacterSummary[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const rawId = rec.id ?? rec.characterId;
    const id: HunteraCharacterId | null =
      typeof rawId === 'string' && rawId.trim().length > 0
        ? rawId
        : typeof rawId === 'number' && Number.isFinite(rawId) && rawId > 0
          ? rawId
          : null;
    const name = typeof rec.name === 'string' ? rec.name.trim() : '';
    if (id === null || !name) continue;
    result.push({
      id,
      name,
      level: typeof rec.level === 'number' && Number.isFinite(rec.level) ? rec.level : 1,
      vocation: typeof rec.vocation === 'string' ? rec.vocation : null,
      online: rec.online === true || rec.inGame === true || rec.isOnline === true,
    });
  }
  return result;
}

function resolveHunteraWsUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl, HUNTERA_ORIGIN);
    if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
      const pathPart =
        !parsed.port || parsed.port === '7171' ? '/game-socket' : `/game-socket-${parsed.port}`;
      return `wss://huntera.com.br${pathPart}${parsed.search}`;
    }
    if (parsed.protocol === 'http:') parsed.protocol = 'ws:';
    if (parsed.protocol === 'https:') parsed.protocol = 'wss:';
    return parsed.toString();
  } catch {
    return 'wss://huntera.com.br/game-socket';
  }
}

const DISCORD_COLORS: Record<HunteraAlertKind, number> = {
  death: 0xef4444,
  'hunt-stopped': 0xf97316,
  'connection-lost': 0xef4444,
  'low-stamina': 0xf59e0b,
  'prey-ending': 0xeab308,
  'imbuement-ending': 0xeab308,
  'low-supplies': 0xf97316,
  'backpack-full': 0xf59e0b,
  'level-up': 0x22c55e,
  'rare-loot': 0xfacc15,
};

export class HunteraEcoManager {
  private readonly sessions = new Map<string, EcoSession>();
  private alertsConfig: HunteraEcoAlertsConfig;
  private emitTimer: NodeJS.Timeout | null = null;
  private digestTimer: NodeJS.Timeout | null = null;
  private discordSentTimestamps: number[] = [];

  constructor(
    private readonly window: BaseWindow,
    private readonly getProfiles: () => ProfileConfig[],
    private readonly onStateChange: () => void,
    private readonly onFocusHunteraProfile?: (profileId: string) => void,
    initialAlertsConfig?: HunteraEcoAlertsConfig,
    private readonly onSaveAlertsConfig?: (cfg: HunteraEcoAlertsConfig) => void,
  ) {
    this.alertsConfig = normalizeHunteraAlertsConfig(
      initialAlertsConfig ?? createDefaultHunteraAlertsConfig(),
    );
    this.syncDigestTimer();
  }

  get snapshot(): HunteraEcoSnapshot {
    const profiles: Record<string, HunteraEcoProfileSnapshot> = {};
    for (const [profileId, session] of this.sessions) {
      profiles[profileId] = {
        ...session.state,
        idle: session.state.idle ? { ...session.state.idle } : null,
        skills: [...session.state.skills],
        backpack: { ...session.state.backpack },
        satchelSupplies: [...session.state.satchelSupplies],
        huntRoute: session.state.huntRoute
          ? {
              ...session.state.huntRoute,
              stops: [...session.state.huntRoute.stops],
            }
          : null,
        analyzer: {
          ...session.state.analyzer,
          topLoot: [...session.state.analyzer.topLoot],
          topSupplies: [...session.state.analyzer.topSupplies],
        },
        preys: [...session.state.preys],
        imbuements: [...session.state.imbuements],
        bestiary: {
          ...session.state.bestiary,
          currentHuntMonsters: [...session.state.bestiary.currentHuntMonsters],
        },
        party: {
          ...session.state.party,
          members: [...session.state.party.members],
        },
        characters: [...session.state.characters],
        twitchBonuses: { ...session.state.twitchBonuses },
        recentAlerts: [...session.state.recentAlerts],
      };
    }
    return {
      alerts: { ...this.alertsConfig },
      profiles,
    };
  }

  isEcoEnabled(profileId: string): boolean {
    return this.sessions.get(profileId)?.state.enabled === true;
  }

  setAlertsEnabled(enabled: boolean): void {
    this.updateAlertsConfig({ enabled });
  }

  updateAlertsConfig(patch: Partial<HunteraEcoAlertsConfig>): void {
    const merged = { ...this.alertsConfig, ...patch };
    if (typeof patch.discordWebhookUrl === 'string') {
      const trimmed = patch.discordWebhookUrl.trim();
      if (trimmed.length > 0 && !isValidDiscordWebhookUrl(trimmed)) {
        throw new Error(
          L`URL de Webhook inválida. Use um link oficial https://discord.com/api/webhooks/...`,
        );
      }
      merged.discordWebhookUrl = trimmed;
      if (!trimmed) {
        merged.discordWebhookEnabled = false;
      }
    }
    this.alertsConfig = normalizeHunteraAlertsConfig(merged);
    this.syncDigestTimer();
    this.onSaveAlertsConfig?.({ ...this.alertsConfig });
    this.emitNow();
  }

  async sendExternalDiscordNotice(
    title: string,
    description: string,
    color = 0x6366f1,
    /** A notice of the game itself: it never uses the places kept for a crash or a reminder. */
    minor = false,
  ): Promise<void> {
    if (
      !this.alertsConfig.discordWebhookEnabled ||
      !isValidDiscordWebhookUrl(this.alertsConfig.discordWebhookUrl)
    ) {
      return;
    }
    const now = Date.now();
    this.discordSentTimestamps = this.discordSentTimestamps.filter((ts) => now - ts < 30_000);
    if (this.discordSentTimestamps.length >= (minor ? 4 : 8)) return;
    this.discordSentTimestamps.push(now);
    try {
      await fetch(this.alertsConfig.discordWebhookUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: AbortSignal.timeout(6_000),
        body: JSON.stringify({
          username: 'MithHub',
          embeds: [
            {
              title,
              description,
              color,
              timestamp: new Date(now).toISOString(),
              footer: { text: L`MithHub · Lembretes` },
            },
          ],
        }),
      });
    } catch {
      // Never block or log webhook URL
    }
  }

  private syncDigestTimer(): void {
    if (this.digestTimer) {
      clearInterval(this.digestTimer);
      this.digestTimer = null;
    }
    const mins = this.alertsConfig.discordDigestIntervalMin;
    if (
      !this.alertsConfig.discordWebhookEnabled ||
      !isValidDiscordWebhookUrl(this.alertsConfig.discordWebhookUrl) ||
      mins <= 0
    ) {
      return;
    }
    this.digestTimer = setInterval(() => {
      void this.sendPeriodicDigest();
    }, mins * 60_000);
  }

  private async sendPeriodicDigest(): Promise<void> {
    if (
      !this.alertsConfig.discordWebhookEnabled ||
      !isValidDiscordWebhookUrl(this.alertsConfig.discordWebhookUrl)
    ) {
      return;
    }
    const embed = buildHunteraDigestEmbed(
      [...this.sessions.values()].map((s) => s.state),
    );
    if (!embed) return;
    try {
      await fetch(this.alertsConfig.discordWebhookUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: AbortSignal.timeout(6_000),
        body: JSON.stringify({
          username: 'MithHub · Huntera Eco',
          embeds: [embed],
        }),
      });
    } catch {
      // Ignore transient Discord errors
    }
  }

  async testDiscordWebhook(candidateUrl?: string): Promise<{ ok: boolean; error?: string }> {
    const url = (candidateUrl ?? this.alertsConfig.discordWebhookUrl).trim();
    if (!isValidDiscordWebhookUrl(url)) {
      return {
        ok: false,
        error: L`URL inválida. Use um webhook oficial https://discord.com/api/webhooks/...`,
      };
    }
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: AbortSignal.timeout(6_000),
        body: JSON.stringify({
          username: 'MithHub · Huntera Eco',
          embeds: [
            {
              title: L`✅ Webhook conectado com sucesso!`,
              description:
                L`Os alertas do Modo Economia do Huntera (morte, caçada parada, stamina, supplies, mochila, prey, imbuement, level up e loot raro) chegarão aqui.`,
              color: 0x22c55e,
              timestamp: new Date().toISOString(),
            },
          ],
        }),
      });
      if (!res.ok) {
        return { ok: false, error: L`Discord retornou HTTP ${res.status}.` };
      }
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : L`Falha ao enviar teste para o Discord.`,
      };
    }
  }

  /**
   * Enables Eco Mode for a Huntera profile (read-only WebSocket connection using
   * the profile's logged-in Huntera session cookies).
   * Caller should suspend/remove the heavy Huntera WebContentsView BEFORE calling
   * this so Huntera doesn't see two concurrent connections for the same character.
   */
  async enableEco(profileId: string, characterId?: HunteraCharacterId | null): Promise<void> {
    const profile = this.getProfiles().find((p) => p.id === profileId);
    if (!profile) throw new Error(L`Perfil inválido.`);

    let session = this.sessions.get(profileId);
    if (!session) {
      session = {
        profileId,
        state: createEmptyHunteraProfileSnapshot(profileId, true),
        ctx: createHunteraReducerContext(),
        socket: null,
        pingTimer: null,
        reconnectTimer: null,
        reconnectAttempts: 0,
        lostTimer: null,
        everConnected: false,
        generation: 0,
        disposed: false,
      };
      this.sessions.set(profileId, session);
    }

    this.closeSocketOnly(session);
    session.disposed = false;
    session.state.enabled = true;
    session.state.errorMessage = null;
    session.state.status = 'connecting';
    session.reconnectAttempts = 0;
    if (
      (typeof characterId === 'string' && characterId.trim().length > 0) ||
      (typeof characterId === 'number' && Number.isFinite(characterId))
    ) {
      session.state.selectedCharacterId = characterId;
    }
    session.generation += 1;
    const gen = session.generation;
    this.emitNow();

    await this.connectSession(session, profile, gen);
  }

  disableEco(profileId: string): void {
    const session = this.sessions.get(profileId);
    if (!session) return;
    session.generation += 1;
    session.disposed = true;
    this.closeSocketOnly(session);
    session.state.enabled = false;
    session.state.status = 'idle';
    session.state.latencyMs = null;
    this.sessions.delete(profileId);
    this.emitNow();
  }

  async selectCharacter(profileId: string, characterId: HunteraCharacterId): Promise<void> {
    await this.enableEco(profileId, characterId);
  }

  async reconnect(profileId: string): Promise<void> {
    const session = this.sessions.get(profileId);
    if (!session || !session.state.enabled) return;
    await this.enableEco(profileId, session.state.selectedCharacterId);
  }

  pruneRemovedProfiles(validProfileIds: Set<string>): void {
    let changed = false;
    for (const [profileId, session] of [...this.sessions]) {
      if (!validProfileIds.has(profileId)) {
        session.generation += 1;
        session.disposed = true;
        this.closeSocketOnly(session);
        this.sessions.delete(profileId);
        changed = true;
      }
    }
    if (changed) this.emitNow();
  }

  dispose(): void {
    if (this.emitTimer) {
      clearTimeout(this.emitTimer);
      this.emitTimer = null;
    }
    if (this.digestTimer) {
      clearInterval(this.digestTimer);
      this.digestTimer = null;
    }
    for (const session of this.sessions.values()) {
      session.generation += 1;
      session.disposed = true;
      this.closeSocketOnly(session);
    }
    this.sessions.clear();
  }

  private async connectSession(
    session: EcoSession,
    profile: ProfileConfig,
    gen: number,
  ): Promise<void> {
    const electronSession = getProfileSession(profile);

    try {
      // 1. Fetch characters using the profile's existing Huntera cookies
      const charsRes = await electronSession.fetch(`${HUNTERA_ORIGIN}/api/characters`, {
        method: 'GET',
        credentials: 'include',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
        },
      });

      if (session.generation !== gen || session.disposed) return;

      if (charsRes.status === 401 || charsRes.status === 403) {
        session.state.status = 'auth-required';
        session.state.errorMessage =
          L`Faça login no Huntera neste perfil antes de ativar o Modo Economia.`;
        this.emitNow();
        return;
      }

      if (!charsRes.ok) {
        if (session.everConnected) {
          this.scheduleReconnect(session, gen, L`Falha ao listar personagens (HTTP ${charsRes.status}).`);
          return;
        }
        session.state.status = 'error';
        session.state.errorMessage = L`Falha ao listar personagens (HTTP ${charsRes.status}).`;
        this.emitNow();
        return;
      }

      const charsPayload = (await charsRes.json()) as unknown;
      if (session.generation !== gen || session.disposed) return;

      const characters = parseCharactersPayload(charsPayload);
      session.state.characters = characters;

      if (characters.length === 0) {
        session.state.status = 'error';
        session.state.errorMessage = L`Nenhum personagem encontrado nesta conta do Huntera.`;
        this.emitNow();
        return;
      }

      // Pick explicitly selected character, or currently online character, or the single character on account
      let chosen =
        characters.find(
          (c) =>
            session.state.selectedCharacterId !== null &&
            String(c.id) === String(session.state.selectedCharacterId),
        ) ??
        characters.find((c) => c.online) ??
        (characters.length === 1 ? characters[0] : null);

      if (!chosen) {
        session.state.status = 'select-character';
        session.state.errorMessage = null;
        this.emitNow();
        return;
      }

      session.state.selectedCharacterId = chosen.id;
      session.state.characterName = chosen.name;
      session.state.level = chosen.level;
      session.state.vocation = chosen.vocation;
      this.emitNow();

      // 2. Request a game WebSocket ticket (retried briefly if character is still saving after webview close)
      let ticketData: { ticket?: string; websocketUrl?: string } | null = null;
      for (let attempt = 0; attempt < 8; attempt += 1) {
        if (session.generation !== gen || session.disposed) return;
        const ticketRes = await electronSession.fetch(`${HUNTERA_ORIGIN}/api/game-tickets`, {
          method: 'POST',
          credentials: 'include',
          headers: {
            accept: 'application/json',
            'content-type': 'application/json',
            origin: HUNTERA_ORIGIN,
            referer: `${HUNTERA_ORIGIN}/`,
          },
          body: JSON.stringify({ characterId: chosen.id }),
        });

        if (session.generation !== gen || session.disposed) return;

        let body: Record<string, unknown> = {};
        try {
          body = (await ticketRes.json()) as Record<string, unknown>;
        } catch {
          body = {};
        }

        if (ticketRes.ok && typeof body.ticket === 'string') {
          ticketData = {
            ticket: body.ticket,
            websocketUrl:
              typeof body.websocketUrl === 'string'
                ? body.websocketUrl
                : 'wss://huntera.com.br/game-socket',
          };
          break;
        }

        console.warn(
          '[huntera-eco] game-tickets failed:',
          ticketRes.status,
          typeof body.error === 'string' ? body.error : '(no error)',
          body.saving ? 'saving=true' : '',
          body.busy ? 'busy=true' : '',
        );

        if (ticketRes.status === 401 || ticketRes.status === 403) {
          session.state.status = 'auth-required';
          session.state.errorMessage =
            L`Sessão do Huntera expirada neste perfil. Abra o jogo para entrar novamente.`;
          this.emitNow();
          return;
        }

        if (body.challengeRequired === true) {
          session.state.status = 'challenge-required';
          session.state.errorMessage =
            L`O Huntera pediu verificação anti-bot (Turnstile) para entrar. Abra o jogo neste perfil uma vez e tente novamente.`;
          this.emitNow();
          return;
        }

        if (body.saving === true || body.busy === true || ticketRes.status === 429) {
          const retryMs =
            typeof body.retryAfterMs === 'number' && body.retryAfterMs > 0
              ? Math.min(body.retryAfterMs, 5_000)
              : 1_200 * (attempt + 1);
          await new Promise((r) => setTimeout(r, retryMs));
          continue;
        }

        if (session.everConnected) {
          this.scheduleReconnect(session, gen, L`Ticket recusado (HTTP ${ticketRes.status}).`);
          return;
        }
        session.state.status = 'error';
        session.state.errorMessage =
          typeof body.error === 'string' && body.error.trim()
            ? body.error.trim()
            : L`Não foi possível obter ticket do servidor (HTTP ${ticketRes.status}).`;
        this.emitNow();
        return;
      }

      if (!ticketData?.ticket || !ticketData.websocketUrl) {
        if (session.everConnected) {
          this.scheduleReconnect(session, gen, L`Servidor ocupado ao salvar o personagem.`);
          return;
        }
        session.state.status = 'error';
        session.state.errorMessage = L`Servidor ocupado ao salvar o personagem. Tente reconectar.`;
        this.emitNow();
        return;
      }

      // 3. Open lightweight native WebSocket in main process with Origin, User-Agent and session cookies
      const wsUrl = resolveHunteraWsUrl(ticketData.websocketUrl);
      const wsHeaders: Record<string, string> = {
        Origin: HUNTERA_ORIGIN,
        'User-Agent': electronSession.getUserAgent(),
      };
      try {
        const wsOriginUrl = wsUrl.replace(/^wss:/i, 'https:').replace(/^ws:/i, 'http:');
        const cookies = await electronSession.cookies.get({ url: wsOriginUrl });
        const fallbackCookies =
          cookies.length > 0 ? cookies : await electronSession.cookies.get({ url: HUNTERA_ORIGIN });
        if (fallbackCookies.length > 0) {
          wsHeaders.Cookie = fallbackCookies.map((c) => `${c.name}=${c.value}`).join('; ');
        }
      } catch {
        // Proceed without Cookie header if unavailable
      }
      if (session.generation !== gen || session.disposed) return;

      const wsTargetLog = (() => {
        try {
          const u = new URL(wsUrl);
          return `${u.protocol}//${u.host}${u.pathname}`;
        } catch {
          return '(invalid ws url)';
        }
      })();
      console.warn('[huntera-eco] opening ws:', wsTargetLog, 'profile:', profile.id);

      const WebSocketCtor = WebSocket as unknown as new (
        url: string,
        init?: { headers?: Record<string, string> },
      ) => WebSocket;
      const ws = new WebSocketCtor(wsUrl, { headers: wsHeaders });
      ws.binaryType = 'arraybuffer';
      session.socket = ws;

      const ticket = ticketData.ticket;
      let lastPingSentAt = 0;
      let lastFrameAt = Date.now();
      let closed = false;
      let loggedFirstFrame = false;

      ws.addEventListener('open', () => {
        if (session.generation !== gen || session.disposed || session.socket !== ws) {
          ws.close();
          return;
        }
        console.warn('[huntera-eco] ws open:', wsTargetLog, 'profile:', profile.id);
        lastFrameAt = Date.now();
        session.state.status = 'connected';
        session.state.errorMessage = null;
        session.state.updatedAt = Date.now();

        ws.send(
          encodeHunteraClientFrame('authenticate', {
            clientVersion: HUNTERA_CLIENT_VERSION,
            ticket,
          }),
        );

        // Request read-only Twitch link/bonus status once authenticated
        setTimeout(() => {
          if (session.socket === ws && ws.readyState === WebSocket.OPEN) {
            try {
              ws.send(encodeHunteraClientFrame('twitch-open', {}));
            } catch {
              // ignore
            }
          }
        }, 1_500);

        session.pingTimer = setInterval(() => {
          if (session.socket !== ws || ws.readyState !== WebSocket.OPEN) return;
          if (Date.now() - lastFrameAt > SILENT_SOCKET_MS) {
            handleClose(1006, L`sem resposta do servidor`);
            ws.close();
            return;
          }
          lastPingSentAt = Date.now();
          try {
            ws.send(encodeHunteraClientFrame('ping', { t: lastPingSentAt }));
          } catch {
            // ignore
          }
        }, PING_INTERVAL_MS);

        this.emitNow();
      });

      ws.addEventListener('message', async (event) => {
        if (session.generation !== gen || session.disposed || session.socket !== ws) return;
        let data: unknown = event.data;
        if (typeof Blob !== 'undefined' && data instanceof Blob) {
          data = await data.arrayBuffer();
        }
        if (!(data instanceof ArrayBuffer) && !(data instanceof Uint8Array)) return;

        const frames = decodeHunteraServerFrames(data, inflateRaw);
        lastFrameAt = Date.now();
        if (frames.length === 0) return;
        if (!session.everConnected || session.reconnectAttempts > 0 || session.lostTimer) {
          session.everConnected = true;
          session.reconnectAttempts = 0;
          this.clearLostTimer(session);
        }

        if (!loggedFirstFrame) {
          loggedFirstFrame = true;
          console.warn(
            '[huntera-eco] first frames received:',
            frames.map((f) => f.type).join(', '),
          );
        }

        let shouldEmit = false;
        const now = Date.now();

        for (const msg of frames) {
          if (msg.type === 'pong') {
            const sentT = typeof msg.t === 'number' ? msg.t : lastPingSentAt;
            if (sentT > 0) {
              session.state.latencyMs = Math.max(0, Math.round(now - sentT));
              shouldEmit = true;
            }
            continue;
          }

          if (msg.type === 'instance-enter' && ws.readyState === WebSocket.OPEN) {
            try {
              ws.send(encodeHunteraClientFrame('client-ready', {}));
            } catch {
              // ignore
            }
          }

          const alerts = applyHunteraServerMessage(
            session.state,
            msg,
            session.ctx,
            this.alertsConfig,
            now,
          );
          shouldEmit = true;

          if (alerts.length > 0) {
            this.dispatchOsAlerts(session.profileId, alerts, session.state);
          }
        }

        if (shouldEmit) {
          this.scheduleEmit();
        }
      });

      ws.addEventListener('error', (err) => {
        console.warn(
          '[huntera-eco] ws error:',
          wsTargetLog,
          (err as { message?: string })?.message ?? 'socket error',
        );
      });

      const handleClose = (code: number, reason: string): void => {
        if (closed) return;
        closed = true;
        console.warn('[huntera-eco] ws close:', wsTargetLog, 'code=', code, 'reason=', reason || '(none)');
        // Only this socket's resources: a newer connection may already own the session.
        if (session.socket !== ws) return;
        if (session.pingTimer) {
          clearInterval(session.pingTimer);
          session.pingTimer = null;
        }
        session.socket = null;
        if (session.generation !== gen || session.disposed || !session.state.enabled) return;

        if (SUPERSEDED_CLOSE_CODES.has(code)) {
          this.clearLostTimer(session);
          session.state.latencyMs = null;
          session.state.status = 'superseded';
          session.state.errorMessage = L`Esta conta conectou em outro lugar (código ${code}).`;
          this.emitNow();
          return;
        }
        this.scheduleReconnect(session, gen, reason || L`Reconectando (código ${code})...`);
      };
      ws.addEventListener('close', (event) => handleClose(event.code, event.reason));
    } catch (error) {
      if (session.generation !== gen || session.disposed) return;
      const message = error instanceof Error ? error.message : L`Erro ao conectar no Huntera.`;
      if (session.everConnected) {
        this.scheduleReconnect(session, gen, message);
        return;
      }
      session.state.status = 'error';
      session.state.errorMessage = message;
      this.emitNow();
    }
  }

  private scheduleReconnect(session: EcoSession, gen: number, message: string): void {
    session.state.latencyMs = null;
    session.state.status = 'connecting';
    session.state.errorMessage = message;
    this.emitNow();

    if (session.everConnected && !session.lostTimer) {
      session.lostTimer = setTimeout(() => {
        if (session.generation !== gen || session.disposed || !session.state.enabled) return;
        const now = Date.now();
        const alert: HunteraAlertItem = {
          id: `connection-lost-${now}`,
          kind: 'connection-lost',
          title: L`🔌 Huntera · ${session.state.characterName ?? session.profileId} sem conexão`,
          message: L`O Eco está sem conexão há mais de 1 min. O personagem pode ter voltado para a cidade.`,
          timestamp: now,
        };
        if (!this.alertsConfig.enabled) return;
        session.state.recentAlerts = [alert, ...session.state.recentAlerts].slice(0, 8);
        this.dispatchOsAlerts(session.profileId, [alert], session.state);
        this.emitNow();
      }, CONNECTION_LOST_ALERT_MS);
    }

    const delay = Math.min(
      RECONNECT_MAX_MS,
      RECONNECT_BASE_MS * Math.pow(1.6, session.reconnectAttempts),
    );
    session.reconnectAttempts += 1;
    if (session.reconnectTimer) clearTimeout(session.reconnectTimer);
    session.reconnectTimer = setTimeout(() => {
      session.reconnectTimer = null;
      if (session.generation !== gen || session.disposed || !session.state.enabled) return;
      const profile = this.getProfiles().find((p) => p.id === session.profileId);
      if (profile) void this.connectSession(session, profile, gen);
    }, delay);
  }

  private clearLostTimer(session: EcoSession): void {
    if (session.lostTimer) clearTimeout(session.lostTimer);
    session.lostTimer = null;
  }

  private dispatchOsAlerts(
    profileId: string,
    alerts: HunteraAlertItem[],
    state: HunteraEcoProfileSnapshot,
  ): void {
    if (!this.alertsConfig.enabled) return;
    if (!this.window.isDestroyed() && !this.window.isFocused()) {
      try {
        this.window.flashFrame(true);
      } catch {
        // ignore on platforms without flashFrame
      }
    }

    if (Notification.isSupported()) {
      for (const alert of alerts) {
        try {
          const notification = new Notification({
            title: alert.title,
            body: alert.message,
            silent: false,
          });
          notification.on('click', () => {
            if (!this.window.isDestroyed()) {
              if (!this.window.isVisible()) this.window.show();
              if (this.window.isMinimized()) this.window.restore();
              this.window.focus();
            }
            this.onFocusHunteraProfile?.(profileId);
          });
          notification.show();
        } catch {
          // ignore notification backend errors
        }
      }
    }

    if (
      this.alertsConfig.discordWebhookEnabled &&
      isValidDiscordWebhookUrl(this.alertsConfig.discordWebhookUrl)
    ) {
      void this.sendDiscordAlerts(this.alertsConfig.discordWebhookUrl, alerts, state);
    }
  }

  private async sendDiscordAlerts(
    webhookUrl: string,
    alerts: HunteraAlertItem[],
    state: HunteraEcoProfileSnapshot,
  ): Promise<void> {
    if (!isValidDiscordWebhookUrl(webhookUrl) || alerts.length === 0) return;

    // Rate-limit bursts (max 8 Discord posts per 30s)
    const now = Date.now();
    this.discordSentTimestamps = this.discordSentTimestamps.filter((ts) => now - ts < 30_000);
    if (this.discordSentTimestamps.length >= 8) return;
    this.discordSentTimestamps.push(now);

    const fields: Array<{ name: string; value: string; inline: boolean }> = [];
    if (state.huntName) {
      fields.push({ name: L`Local`, value: state.huntName, inline: true });
    }
    if (state.analyzer.xpPerHour > 0) {
      fields.push({
        name: 'XP / h',
        value: formatHunteraCompactNumber(state.analyzer.xpPerHour),
        inline: true,
      });
    }
    if (state.analyzer.durationMs > 0) {
      const sign = state.analyzer.profitPerHour >= 0 ? '+' : '';
      fields.push({
        name: 'Profit / h',
        value: `${sign}${formatHunteraCompactNumber(state.analyzer.profitPerHour)} gp`,
        inline: true,
      });
    }
    if (state.staminaMs !== null) {
      fields.push({
        name: 'Stamina',
        value: formatHunteraDurationMs(state.staminaMs),
        inline: true,
      });
    }

    const embeds = alerts.slice(0, 5).map((alert) => ({
      title: alert.title,
      description: alert.message,
      color: DISCORD_COLORS[alert.kind] ?? 0xeab308,
      fields,
      timestamp: new Date(alert.timestamp).toISOString(),
      footer: { text: 'MithHub · Huntera Eco' },
    }));

    try {
      await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: AbortSignal.timeout(6_000),
        body: JSON.stringify({
          username: 'MithHub · Huntera Eco',
          embeds,
        }),
      });
    } catch {
      // Never block or log webhook URL on transient network failures
    }
  }

  private closeSocketOnly(session: EcoSession): void {
    this.clearLostTimer(session);
    if (session.pingTimer) {
      clearInterval(session.pingTimer);
      session.pingTimer = null;
    }
    if (session.reconnectTimer) {
      clearTimeout(session.reconnectTimer);
      session.reconnectTimer = null;
    }
    if (session.socket) {
      try {
        session.socket.close();
      } catch {
        // ignore
      }
      session.socket = null;
    }
  }

  private scheduleEmit(): void {
    if (this.emitTimer) return;
    this.emitTimer = setTimeout(() => {
      this.emitTimer = null;
      this.onStateChange();
    }, EMIT_THROTTLE_MS);
  }

  private emitNow(): void {
    if (this.emitTimer) {
      clearTimeout(this.emitTimer);
      this.emitTimer = null;
    }
    this.onStateChange();
  }
}
