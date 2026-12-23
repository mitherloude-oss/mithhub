/** Scripts that run inside the Twitch and Kick pages. They only read, except for the two free rewards. */

/**
 * Answers [status, time, width, height, decoded frames, page width in CSS pixels, page hidden, quality Kick keeps];
 * src/shared/lives.ts readPlayerLook reads it.
 */
export const READ_PLAYER_JS = `(() => {
  const videos = [...document.querySelectorAll('video')];
  // Kick's page has other videos besides the stream: reading one of them showed 1080p for a stream in 160p.
  const own = videos.find(v => v.id === 'video-player');
  const active = own || videos.find(v => v.readyState >= 2 && v.videoWidth > 0) || videos[0];
  let kept = null;
  try { if (/(^|\.)kick\.com$/.test(location.hostname)) kept = sessionStorage.getItem('stream_quality') ?? ''; } catch {}
  const others = own ? videos.filter(v => v !== own && !v.paused && v.videoWidth > 0).length : 0;
  const page = [window.innerWidth, document.hidden, kept, others];
  if (!active) return ['unknown', null, null, null, null, ...page];
  const status = active.paused ? 'paused' : active.muted || active.volume === 0 ? 'player-muted' : 'playing';
  const quality = typeof active.getVideoPlaybackQuality === 'function' ? active.getVideoPlaybackQuality() : null;
  return [status, active.currentTime, active.videoWidth, active.videoHeight, quality ? quality.totalVideoFrames : null, ...page];
})()`;

/**
 * Kick's page plays other videos around the stream, silent ones that nobody sees while it is hidden. They
 * stop only while the stream itself plays: an ad that takes its place is left alone.
 */
export const PAUSE_KICK_EXTRAS_JS = `(() => {
  const own = document.getElementById('video-player');
  if (!own || own.paused || own.readyState < 2 || !(own.videoWidth > 0)) return 0;
  const extras = [...document.querySelectorAll('video')].filter(v => v !== own && !v.paused && (v.muted || v.loop));
  for (const video of extras) video.pause();
  return extras.length;
})()`;

/**
 * Twitch draws the balance as rolling digits, and a hidden stream freezes them halfway (it read 0 or 2).
 * The exact number is in the component that draws them; without it there is no reading, never a wrong one.
 */
export const READ_POINTS_JS = `(() => {
  const twitch = document.querySelector('[data-test-selector="community-points-summary"], .community-points-summary');
  if (twitch) {
    const start = twitch.querySelector('[data-test-selector="copo-balance-string"]') ?? twitch;
    const key = Object.keys(start).find((name) => name.startsWith('__reactFiber$'));
    for (let node = key ? start[key] : null, steps = 0; node && steps < 40; node = node.return, steps += 1) {
      const balance = node.memoizedProps?.balance;
      if (Number.isSafeInteger(balance) && balance >= 0) return String(balance);
    }
    return null;
  }
  const kick = document.querySelector('[data-testid="channel-points-value"]');
  if (!kick) return null;
  // The number on the screen is rounded ("1.2K"); the whole one is in its title.
  const exact = kick.querySelector('[title]')?.getAttribute('title') ?? '';
  if (/^\\d+$/.test(exact)) return exact;
  const flow = kick.querySelector('number-flow-react, number-flow');
  return (flow && flow.data && flow.data.valueAsString) || kick.textContent || null;
})()`;

/**
 * Kick's page only asks for the balance when it opens or when someone comes back to the window, which never
 * happens to a hidden stream. This makes the page ask again, with its own request.
 */
export const REFRESH_KICK_POINTS_JS = `(() => {
  const start = document.querySelector('[data-testid="channel-points-button"], [data-testid="channel-points-error-button"]');
  const key = start && Object.keys(start).find((name) => name.startsWith('__reactFiber$'));
  for (let node = key ? start[key] : null, steps = 0; node && steps < 1000; node = node.return, steps += 1) {
    const client = node.memoizedProps?.client;
    if (typeof client?.refetchQueries !== 'function') continue;
    void client.refetchQueries({ queryKey: ['ChannelPoints', 'points'] });
    return true;
  }
  return false;
})()`;

/** Clicks Twitch's own "claim bonus" chest when it is there. Answers whether there was one. */
export const CLAIM_CHEST_JS = `(() => {
  const summary = document.querySelector('[data-test-selector="community-points-summary"], .community-points-summary');
  const icon = document.querySelector('.claimable-bonus__icon');
  const button = icon?.closest('button')
    ?? [...(summary?.querySelectorAll('button') ?? [])].find((b) => !b.closest('.reward-center, [class*="reward-center"]') && /^(claim bonus|resgatar b[oô]nus|reclamar bonificaci[oó]n)$/i.test((b.getAttribute('aria-label') ?? '').trim()));
  if (!button) return false;
  button.click();
  return true;
})()`;

/**
 * Kick has no chest: points arrive by themselves. It has one reward a day after an hour watched, and
 * shows its own notice when it is ready. Only the claim button of that notice is clicked: its title has
 * to say so, it must hold a single claim button, and nothing in it may talk about a price, so a channel
 * reward that costs points is never bought, not even one a streamer named "daily reward".
 */
export const CLAIM_KICK_DAILY_JS = `(() => {
  const claim = /^(claim( reward)?|resgatar( recompensa)?|reclamar( recompensa)?)$/i;
  const daily = /daily reward|recompensas? di[aá]ria/i;
  const price = /\\b(costs?|custa|custo|costo|cuesta|spend|gast(ar|a|e)|redeem|unlock|desbloque(ar|ie)|canjear|balance|saldo|points?|pontos?|puntos?)\\b|\\d{2,}/i;
  for (const box of document.querySelectorAll('[role="dialog"], [role="alertdialog"], [role="status"], [data-sonner-toast]')) {
    // Piece by piece: textContent glues "Daily reward" to "Costs 500" and the price would go unseen.
    const pieces = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    let text = '';
    while (pieces.nextNode()) text += ' ' + pieces.currentNode.data;
    text = text.trim();
    if (text.length > 300 || price.test(text)) continue;
    if (box.querySelector('input, textarea, [data-testid="channel-points-value"]')) continue;
    const label = document.getElementById(box.getAttribute('aria-labelledby') ?? '') ?? box.querySelector('h1, h2, h3, h4, [data-title]');
    if (!daily.test(label ? label.textContent ?? '' : box.getAttribute('aria-label') ?? text)) continue;
    const buttons = [...box.querySelectorAll('button')].filter((b) => claim.test((b.textContent ?? '').trim()));
    if (buttons.length !== 1 || buttons[0].disabled) continue;
    buttons[0].click();
    return true;
  }
  return false;
})()`;
