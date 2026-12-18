import * as crypto from 'node:crypto';
import { BaseWindow, Notification } from 'electron';
import {
  MAX_REMINDER_TIMERS,
  normalizeReminderTimers,
  tickDueReminderTimers,
  type CreateReminderTimerInput,
  type ReminderTimer,
} from '../shared/timers';
import { L } from '../shared/messages';

export class TimerManager {
  private timers: ReminderTimer[];
  private tickHandle: NodeJS.Timeout | null = null;

  constructor(
    private readonly window: BaseWindow,
    initialTimers: readonly ReminderTimer[] | undefined,
    private readonly onSave: (timers: ReminderTimer[]) => void,
    private readonly onStateChange: () => void,
    private readonly onFocusGame?: (gameId: string) => void,
    private readonly onSendDiscord?: (title: string, description: string) => Promise<void>,
    private readonly getGameName?: (gameId: string) => string | undefined,
  ) {
    this.timers = normalizeReminderTimers(initialTimers ?? []);
    this.startLoop();
  }

  get snapshot(): ReminderTimer[] {
    return this.timers.map((t) => ({ ...t }));
  }

  replaceAll(next: readonly ReminderTimer[] | undefined): void {
    this.timers = normalizeReminderTimers(next ?? []);
    this.onStateChange();
  }

  addTimer(input: CreateReminderTimerInput): ReminderTimer {
    if (this.timers.length >= MAX_REMINDER_TIMERS) {
      throw new Error(L`Limite máximo de ${MAX_REMINDER_TIMERS} lembretes atingido.`);
    }
    const label = input.label.trim().slice(0, 80);
    if (!label) throw new Error(L`Informe o nome do lembrete.`);
    const intervalMinutes = Math.max(1, Math.min(1440, Math.round(input.intervalMinutes)));
    const now = Date.now();
    const timer: ReminderTimer = {
      id: `tmr-${crypto.randomBytes(4).toString('hex')}`,
      label,
      gameId: input.gameId && input.gameId.trim() ? input.gameId.trim() : null,
      intervalMinutes,
      recurring: input.recurring === true,
      nextFireAt: now + intervalMinutes * 60_000,
      sendToDiscord: input.sendToDiscord === true,
      enabled: true,
    };
    this.timers = [...this.timers, timer];
    this.persistAndEmit();
    return timer;
  }

  toggleTimer(id: string): void {
    const now = Date.now();
    let found = false;
    this.timers = this.timers.map((t) => {
      if (t.id !== id) return t;
      found = true;
      const nextEnabled = !t.enabled;
      return {
        ...t,
        enabled: nextEnabled,
        nextFireAt: nextEnabled ? now + t.intervalMinutes * 60_000 : t.nextFireAt,
      };
    });
    if (!found) throw new Error(L`Lembrete não encontrado.`);
    this.persistAndEmit();
  }

  deleteTimer(id: string): void {
    const next = this.timers.filter((t) => t.id !== id);
    if (next.length === this.timers.length) return;
    this.timers = next;
    this.persistAndEmit();
  }

  dispose(): void {
    if (this.tickHandle) {
      clearInterval(this.tickHandle);
      this.tickHandle = null;
    }
  }

  private startLoop(): void {
    this.tickHandle = setInterval(() => {
      const { due, nextTimers, changed } = tickDueReminderTimers(this.timers, Date.now());
      if (!changed) return;
      this.timers = nextTimers;
      this.persistAndEmit();
      for (const item of due) {
        this.fireTimer(item);
      }
    }, 5_000);
  }

  private fireTimer(timer: ReminderTimer): void {
    const gameName = timer.gameId ? this.getGameName?.(timer.gameId) : undefined;
    const title = gameName ? `⏰ ${gameName} · ${timer.label}` : `⏰ ${timer.label}`;
    const body = timer.recurring
      ? L`Lembrete recorrente (${timer.intervalMinutes} min) disparado.`
      : L`Timer de ${timer.intervalMinutes} min concluído.`;

    if (!this.window.isDestroyed() && !this.window.isFocused()) {
      try {
        this.window.flashFrame(true);
      } catch {
        // ignore
      }
    }

    if (Notification.isSupported()) {
      try {
        const n = new Notification({ title, body, silent: false });
        n.on('click', () => {
          if (!this.window.isDestroyed()) {
            if (!this.window.isVisible()) this.window.show();
            if (this.window.isMinimized()) this.window.restore();
            this.window.focus();
          }
          if (timer.gameId) this.onFocusGame?.(timer.gameId);
        });
        n.show();
      } catch {
        // ignore notification errors
      }
    }

    if (timer.sendToDiscord && this.onSendDiscord) {
      void this.onSendDiscord(title, body);
    }
  }

  private persistAndEmit(): void {
    this.onSave(this.snapshot);
    this.onStateChange();
  }
}
