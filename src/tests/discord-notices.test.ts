/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { FakeWindow, withFakeElectron } from './fake-electron';

it('keeps places in Discord for a crash or a reminder when a game sends many notices', async (t) => {
  const sent: string[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, { body }: { body: string }) => {
    sent.push(JSON.parse(body).embeds[0].title);
    return { ok: true };
  });
  const { HunteraEcoManager } = withFakeElectron<any>('../main/huntera-eco');
  const eco = new HunteraEcoManager(new FakeWindow(), () => [], () => {}, undefined, {
    discordWebhookEnabled: true,
    discordWebhookUrl: `https://discord.com/api/webhooks/987654321098765432/${'a'.repeat(68)}`,
  });
  for (let i = 0; i < 20; i += 1) await eco.sendExternalDiscordNotice('game', 'x', undefined, true);
  assert.equal(sent.length, 4);
  await eco.sendExternalDiscordNotice('crash', 'x');
  assert.equal(sent.at(-1), 'crash');
  eco.dispose();
});
