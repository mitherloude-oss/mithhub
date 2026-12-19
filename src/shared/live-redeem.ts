import type { LivePlatform } from './lives';

/** PokeIdle's one-hour bonuses sold for channel points. Longer ones cost the same per hour. */
export type LiveBonus = 'xp' | 'capture' | 'shiny';

export const LIVE_BONUSES: readonly LiveBonus[] = ['xp', 'capture', 'shiny'];

/**
 * The reward's whole name and the most it may cost. A channel can sell anything under any name, so a
 * reward with another name ("... (10h)" too) or a higher price is never bought.
 */
export const LIVE_BONUS_RULES: Record<LiveBonus, { title: string; maxCost: number }> = {
  xp: { title: '^(b[oô]nus (de )?)?\\+15% xp( pokeidle)?$', maxCost: 300 },
  capture: { title: '^(b[oô]nus (de )?)?\\+15% capture boost( pokeidle)?$', maxCost: 500 },
  shiny: { title: '^(b[oô]nus (de )?)?\\+15% shiny boost( pokeidle)?$', maxCost: 1000 },
};

export interface LiveRedemption {
  at: number;
  account: string;
  channelId: string;
  bonus: LiveBonus;
  cost: number;
}

export const REDEMPTIONS_KEPT = 200;

export const isLiveBonus = (value: unknown): value is LiveBonus => LIVE_BONUSES.includes(value as LiveBonus);

/** Keeps only known bonuses, each once, always in the same order. */
export function cleanBonuses(value: unknown): LiveBonus[] {
  return Array.isArray(value) ? LIVE_BONUSES.filter((bonus) => value.includes(bonus)) : [];
}

/**
 * The chosen bonuses take turns in each channel, so a cheap one never eats the points of a dear one.
 * Null while the channel has not enough for the one whose turn it is.
 */
export function nextRedemption(chosen: readonly LiveBonus[], history: readonly LiveRedemption[], account: string, channelId: string, balance: number | null): LiveBonus | null {
  if (chosen.length === 0 || balance === null) return null;
  const last = history.filter((one) => one.account === account && one.channelId === channelId).at(-1)?.bonus;
  const after = LIVE_BONUSES.indexOf(last ?? 'shiny');
  const turn = LIVE_BONUSES.map((_, i) => LIVE_BONUSES[(after + 1 + i) % LIVE_BONUSES.length]).find((bonus) => chosen.includes(bonus))!;
  return balance >= LIVE_BONUS_RULES[turn].maxCost ? turn : null;
}

export function normalizeRedemptions(value: unknown, accounts: ReadonlySet<string>): LiveRedemption[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((one): one is LiveRedemption => {
      const { at, account, channelId, bonus, cost } = (one ?? {}) as Partial<LiveRedemption>;
      return Number.isFinite(at) && accounts.has(account ?? '') && /^(twitch|kick):[\w-]{1,64}$/.test(channelId ?? '') && isLiveBonus(bonus) && Number.isInteger(cost);
    })
    .map(({ at, account, channelId, bonus, cost }) => ({ at, account, channelId, bonus, cost }))
    .slice(-REDEMPTIONS_KEPT);
}

/** What the page answered to one try. Only `clicked` may have spent points. */
export type RedeemAnswer = 'clicked' | 'no-panel' | 'no-reward' | 'price' | 'unavailable';

/**
 * Runs inside the Twitch or Kick page and presses the buttons a viewer would: the points panel, the
 * reward, "Redeem". Before the last one it reads, from the component that draws the button, which
 * reward it buys and for how much; if anything differs, or it would take Bits (money), it stops.
 */
export async function redeemInPage(platform: LivePlatform, title: string, maxCost: number): Promise<RedeemAnswer> {
  const name = new RegExp(title, 'i');
  const named = (text: string | null | undefined): boolean => name.test((text ?? '').replace(/\s+/g, ' ').trim());
  const until = async <T>(look: () => T | null | undefined | false, ms: number): Promise<T | null> => {
    for (let waited = 0; waited <= ms; waited += 150) {
      const found = look();
      if (found) return found;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    return null;
  };
  type Props = Record<string, unknown>;
  /** Props of the components around an element, nearest first. */
  const around = (element: Element): Props[] => {
    const key = Object.keys(element).find((one) => one.startsWith('__reactFiber$'));
    const list: Props[] = [];
    type Fiber = { memoizedProps?: Props; return?: Fiber } | null | undefined;
    for (let node = key ? ((element as unknown as Record<string, Fiber>)[key] as Fiber) : null, i = 0; node && i < 60; node = node.return, i += 1) if (node.memoizedProps) list.push(node.memoizedProps);
    return list;
  };
  const twitch = platform === 'twitch';
  const panel = (): Element | null => document.querySelector(twitch ? '[role="dialog"][aria-labelledby="channel-points-reward-center-header"]' : '#rewards-panel');
  const opener = (): HTMLElement | null =>
    document.querySelector<HTMLElement>(twitch ? '[data-test-selector="community-points-summary"] button, .community-points-summary button' : '[data-testid="channel-points-button"]');
  const done = (answer: RedeemAnswer): RedeemAnswer => {
    if (panel()) opener()?.click();
    return answer;
  };
  const items = (): HTMLElement[] =>
    twitch
      ? [...(panel()?.querySelectorAll('[class*="rewardListItem--"]') ?? [])].filter((item) => named(item.querySelector('p[title]')?.getAttribute('title'))).flatMap((item) => item.querySelector('button') ?? [])
      : [...(panel()?.querySelectorAll('button') ?? [])].filter((item) => [...item.querySelectorAll('*')].some((part) => part.childElementCount === 0 && named(part.textContent)));

  if (!panel()) {
    const button = opener();
    if (!button) return 'no-panel';
    button.click();
  }
  if (!(await until(panel, 5000))) return 'no-panel';
  const item = await until(() => {
    const [first] = items();
    if (first) return first;
    // The first time, Twitch explains the points before showing the rewards.
    [...(panel()?.querySelectorAll('button') ?? [])].find((one) => /^(get started|comece agora( mesmo)?!?|empezar|comenzar)$/i.test((one.textContent ?? '').trim()))?.click();
    return null;
  }, 6000);
  if (!item) return done('no-reward');
  item.click();

  type Offer = { title?: unknown; cost?: unknown; pricingType?: unknown; bitsCost?: unknown; is_user_input_required?: unknown; is_paused?: unknown; isUserInputRequired?: unknown };
  const found = await until(() => {
    for (const button of panel()?.querySelectorAll('button') ?? []) {
      const props = around(button);
      const offer = props.find((one) => one.reward && typeof one.reward === 'object')?.reward as Offer | undefined;
      if (!offer || !named(String(offer.title))) continue;
      if (twitch ? props.some((one) => typeof one.cost === 'number' && typeof one.onClick === 'function') : button.type === 'submit' && button.closest('form')) return { button, offer, props };
    }
    return null;
  }, 5000);
  if (!found) return done('no-reward');
  const { button, offer, props } = found;
  const cost = offer.cost;
  if (typeof cost !== 'number' || cost <= 0 || cost > maxCost || offer.pricingType === 'BITS' || Number(offer.bitsCost ?? 0) > 0) return done('price');
  if (twitch && props.find((one) => typeof one.cost === 'number' && typeof one.onClick === 'function')?.cost !== cost) return done('price');
  if (button.disabled || offer.is_paused === true || offer.is_user_input_required === true || offer.isUserInputRequired === true) return done('unavailable');
  button.click();
  await until(() => !panel(), 5000);
  return done('clicked');
}
