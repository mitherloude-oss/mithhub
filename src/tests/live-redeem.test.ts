import assert from 'node:assert/strict';
import test from 'node:test';
import { validateAndNormalizeConfig } from '../config/store';
import { cleanBonuses, LIVE_BONUS_RULES, LIVE_BONUSES, normalizeRedemptions, redeemInPage, redemptionTurn, shownRedemptions, type LiveBonus, type LiveRedemption } from '../shared/live-redeem';

const bought = (bonus: LiveRedemption['bonus'], channelId = 'twitch:a', account = 'p1'): LiveRedemption => ({ at: 1, account, channelId, bonus, cost: 300 });

/** What would be bought with this balance. */
function nextRedemption(chosen: LiveBonus[], history: LiveRedemption[], account: string, channelId: string, balance: number): LiveBonus | null {
  const turn = redemptionTurn(chosen, history, account, channelId);
  return turn && balance >= turn.cost ? turn.bonus : null;
}

test('the chosen bonuses take turns in each channel, each account on its own', () => {
  assert.equal(nextRedemption([], [], 'p1', 'twitch:a', 9999), null);
  assert.equal(nextRedemption(['xp', 'shiny'], [], 'p1', 'twitch:a', 299), null);
  assert.equal(nextRedemption(['xp', 'shiny'], [], 'p1', 'twitch:a', 300), 'xp');
  // After XP it saves up for Shiny instead of spending on XP again.
  assert.equal(nextRedemption(['xp', 'shiny'], [bought('xp')], 'p1', 'twitch:a', 900), null);
  assert.equal(nextRedemption(['xp', 'shiny'], [bought('xp')], 'p1', 'twitch:a', 1000), 'shiny');
  assert.equal(nextRedemption(['xp', 'shiny'], [bought('xp'), bought('shiny')], 'p1', 'twitch:a', 300), 'xp');
  assert.equal(nextRedemption(['xp', 'shiny'], [bought('xp', 'twitch:b'), bought('xp', 'twitch:a', 'p2')], 'p1', 'twitch:a', 300), 'xp');
  assert.equal(nextRedemption(['capture'], [bought('capture')], 'p1', 'twitch:a', 500), 'capture');
});

test('XP costs 200 on Kick and 300 on Twitch', () => {
  assert.equal(nextRedemption(['xp'], [], 'p1', 'kick:a', 199), null);
  assert.equal(nextRedemption(['xp'], [], 'p1', 'kick:a', 200), 'xp');
  assert.equal(nextRedemption(['xp'], [], 'p1', 'twitch:a', 200), null);
});

test('the old single choice becomes the choice of both platforms, and saving it again changes nothing', () => {
  const config = (redeemByAccount: unknown): ReturnType<typeof validateAndNormalizeConfig> =>
    validateAndNormalizeConfig({
      version: 1, activeGameId: 'pokeidle', profiles: [{ id: 'p1', label: 'P1', partition: 'persist:p1' }, { id: 'p2', label: 'P2', partition: 'persist:p2' }],
      games: [{ id: 'pokeidle', name: 'PokeIdle', url: 'https://pokeidle.io/', profileIds: ['p1'], layoutMode: 'single-full' }],
      lives: { layoutMode: 'hidden', muteByDefault: true, pinnedChannels: [], redeemByAccount },
    });
  const migrated = config({ p1: ['shiny', 'xp'], p2: [], gone: ['xp'] });
  assert.deepEqual(migrated.lives?.redeemByAccount, { p1: { twitch: ['xp', 'shiny'], kick: ['xp', 'shiny'] } });
  assert.deepEqual(validateAndNormalizeConfig(migrated).lives?.redeemByAccount, migrated.lives?.redeemByAccount);
  assert.deepEqual(config({ p1: { twitch: ['xp'], kick: ['shiny', 'bits'] }, p2: { kick: ['xp'] } }).lives?.redeemByAccount, { p1: { twitch: ['xp'], kick: ['shiny'] }, p2: { twitch: [], kick: ['xp'] } });
});

test('the screen gets all of today and at least the last 20, newest first', () => {
  const now = new Date(2026, 11, 19, 12).getTime();
  const at = (count: number, time: number): LiveRedemption[] => Array.from({ length: count }, (_, i) => ({ ...bought('xp'), at: time + i }));
  const yesterday = now - 24 * 3_600_000;
  assert.equal(shownRedemptions([...at(50, yesterday), ...at(3, now)], now).length, 20);
  assert.equal(shownRedemptions([...at(50, yesterday), ...at(30, now)], now).length, 30);
  assert.equal(shownRedemptions([...at(5, yesterday), ...at(3, now)], now)[0].at, now + 2);
  assert.deepEqual(shownRedemptions([], now), []);
});

test('only the one-hour reward with the exact name is accepted', () => {
  const fits = (bonus: (typeof LIVE_BONUSES)[number], title: string): boolean => new RegExp(LIVE_BONUS_RULES[bonus].title, 'i').test(title);
  assert.ok(fits('xp', 'Bônus +15% XP PokeIdle') && fits('capture', 'Bônus de +15% Capture Boost') && fits('shiny', 'Bônus de +15% Shiny Boost'));
  for (const title of ['Bônus +15% XP PokeIdle (10h)', 'Hydrate', 'XP', 'Compre +15% XP', 'Bônus de +15% Shiny Boost']) assert.equal(fits('xp', title), false, title);
});

test('settings keep only known bonuses and well-formed purchases', () => {
  assert.deepEqual(cleanBonuses(['shiny', 'xp', 'xp', 'bits']), ['xp', 'shiny']);
  assert.deepEqual(cleanBonuses('xp'), []);
  const accounts = new Set(['p1']);
  assert.deepEqual(normalizeRedemptions([{ ...bought('xp'), name: ' AxT ', extra: 1 }], accounts), [{ ...bought('xp'), name: 'AxT' }]);
  assert.deepEqual(normalizeRedemptions([bought('xp'), bought('xp', 'twitch:a', 'gone'), { bonus: 'bits' }, null], accounts), [bought('xp')]);
});

/** A small page: only what the script reads, with React's component props where React keeps them. */
function fakePage(platform: 'twitch' | 'kick', reward: Record<string, unknown>, shownCost: number, wide = false): { run: (maxCost: number) => Promise<string>; clicks: string[] } {
  const clicks: string[] = [];
  let open = false;
  let chosen = false;
  const key = '__reactFiber$x';
  const el = (more: object): object => ({ querySelectorAll: () => [], querySelector: () => null, childElementCount: 0, textContent: '', ...more });
  const item = el({
    click: () => { clicks.push('item'); chosen = true; },
    querySelectorAll: () => [el({ textContent: reward.title })],
  }) as { click(): void };
  const twitchItem = el({ querySelector: (s: string) => (s === 'button' ? item : { getAttribute: () => reward.title }) });
  const buy = el({
    disabled: false, type: 'submit', closest: () => ({}), textContent: 'Resgatar',
    click: () => { clicks.push('buy'); open = false; },
    [key]: { memoizedProps: { cost: shownCost, onClick: () => {} }, return: { memoizedProps: { reward } } },
  });
  const panel = el({
    // Kick's wide page: the panel is always there, and "inert" while it is closed.
    querySelector: (s: string) => (s === '[inert]' && wide && !open ? {} : null),
    querySelectorAll: (s: string) => (!open ? [] : s.includes('rewardListItem') ? (chosen ? [] : [twitchItem]) : chosen ? [buy] : platform === 'kick' ? [item] : []),
  });
  const opener = { click: () => { clicks.push('panel'); open = !open; } };
  const doc = { querySelector: (s: string) => (s.includes('role="dialog"') || s === '#rewards-panel' ? (open || wide ? panel : null) : opener) };
  // The same text that goes to the page, with the page's document.
  const script = new Function('document', `return (${redeemInPage.toString()})`)(doc) as typeof redeemInPage;
  return { run: (maxCost) => script(platform, LIVE_BONUS_RULES.xp.title, maxCost), clicks };
}

test('kick on a wide page: opens the folded panel, which is in the page even when closed', async () => {
  const page = fakePage('kick', { title: 'Bônus +15% XP PokeIdle', cost: 200 }, 200, true);
  assert.equal(await page.run(300), 'clicked');
  assert.deepEqual(page.clicks, ['panel', 'item', 'buy']);
});

for (const platform of ['twitch', 'kick'] as const) {
  test(`${platform}: buys the right reward and nothing else`, async () => {
    const good = fakePage(platform, { title: 'Bônus +15% XP PokeIdle', cost: 300 }, 300);
    assert.equal(await good.run(300), 'clicked');
    assert.deepEqual(good.clicks, ['panel', 'item', 'buy']);
    const dear = fakePage(platform, { title: 'Bônus +15% XP PokeIdle', cost: 5000 }, 5000);
    assert.equal(await dear.run(300), 'price');
    const bits = fakePage(platform, { title: 'Bônus +15% XP PokeIdle', cost: 300, pricingType: 'BITS' }, 300);
    assert.equal(await bits.run(300), 'price');
    const asks = fakePage(platform, { title: 'Bônus +15% XP PokeIdle', cost: 300, is_user_input_required: true }, 300);
    assert.equal(await asks.run(300), 'unavailable');
    for (const { clicks } of [dear, bits, asks]) assert.equal(clicks.includes('buy'), false);
  });
}
