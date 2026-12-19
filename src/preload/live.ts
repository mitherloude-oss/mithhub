import { ipcRenderer } from 'electron';

// Runs in the Twitch and Kick pages before their own code. The quality has to be there when the player
// starts: written later, the player had already begun in 720p and stayed there, or saved its own choice
// over it. Nothing is exposed to the page. The channel is the same as in src/shared/lives.ts.
const low = ipcRenderer.sendSync('idle-viewer:live-low-quality') === true;

try {
  if (/(^|\.)twitch\.tv$/.test(location.hostname)) {
    if (low) localStorage.setItem('video-quality', '{"default":"160p30"}');
    // The sound is cut by the app, outside the page: for the player it has to be on.
    localStorage.setItem('video-muted', '{"default":false}');
    if (!(Number(localStorage.getItem('volume')) > 0)) localStorage.setItem('volume', '0.5');
  } else if (low && /(^|\.)kick\.com$/.test(location.hostname)) {
    sessionStorage.setItem('stream_quality', '160');
    localStorage.setItem('stream_quality', '160');
  }
} catch {
  // An error page has no storage.
}
