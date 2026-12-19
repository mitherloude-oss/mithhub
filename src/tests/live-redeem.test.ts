import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanBonuses, LIVE_BONUS_RULES, LIVE_BONUSES, nextRedemption, normalizeRedemptions, redeemInPage, type LiveRedemption } from '../shared/live-redeem';

const bought = (bonus: LiveRedemption['bonus'], channelId = 'twitch:a', account = 'p1'): LiveRedemption => ({ at: 1, account, channelId, bonus, cost: 300 });

test('the chosen bonuses take turns in each channel, each account on its own', () => {
  assert.equal(nextRedemption([], [], 'p1', 'twitch:a', 9999), null);
  assert.equal(nextRedemption(['xp'], [], 'p1', 'twitch:a', null), null);
  assert.equal(nextRedemption(['xp', 'shiny'], [], 'p1', 'twitch:a', 299), null);
  assert.equal(nextRedemption(['xp', 'shiny'], [], 'p1', 'twitch:a', 300), 'xp');
  // After XP it saves up for Shiny instead of spending on XP again.
  assert.equal(nextRedemption(['xp', 'shiny'], [bought('xp')], 'p1', 'twitch:a', 900), null);
  assert.equal(nextRedemption(['xp', 'shiny'], [bought('xp')], 'p1', 'twitch:a', 1000), 'shiny');
  assert.equal(nextRedemption(['xp', 'shiny'], [bought('xp'), bought('shiny')], 'p1', 'twitch:a', 300), 'xp');
  assert.equal(nextRedemption(['xp', 'shiny'], [bought('xp', 'twitch:b'), bought('xp', 'twitch:a', 'p2')], 'p1', 'twitch:a', 300), 'xp');
  assert.equal(nextRedemption(['capture'], [bought('capture')], 'p1', 'twitch:a', 500), 'capture');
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
  assert.deepEqual(normalizeRedemptions([bought('xp'), bought('xp', 'twitch:a', 'gone'), { bonus: 'bits' }, null], accounts), [bought('xp')]);
});

/** A small page: only what the script reads, with React's component props where React keeps them. */
function fakePage(platform: 'twitch' | 'kick', reward: Record<string, unknown>, shownCost: number): { run: (maxCost: number) => Promise<string>; clicks: string[] } {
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
    querySelectorAll: (s: string) => (s.includes('rewardListItem') ? (chosen ? [] : [twitchItem]) : chosen ? [buy] : platform === 'kick' ? [item] : []),
  });
  const opener = { click: () => { clicks.push('panel'); open = !open; } };
  const doc = { querySelector: (s: string) => (s.includes('role="dialog"') || s === '#rewards-panel' ? (open ? panel : null) : opener) };
  // The same text that goes to the page, with the page's document.
  const script = new Function('document', `return (${redeemInPage.toString()})`)(doc) as typeof redeemInPage;
  return { run: (maxCost) => script(platform, LIVE_BONUS_RULES.xp.title, maxCost), clicks };
}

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
