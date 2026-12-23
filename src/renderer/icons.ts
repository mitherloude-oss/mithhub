/** Line icons of the hub, all on an 18×18 grid with a 1.7 stroke, colored by the text around them. */
const PATHS = {
  box: '<path d="M2.75 8V6.25a2.5 2.5 0 0 1 2.5-2.5h7.5a2.5 2.5 0 0 1 2.5 2.5V8M2.75 8h12.5v6.25H2.75Z"/><path d="M7.5 8v2.25h3V8"/>',
  alert: '<path d="M9 2.75 16 15H2Z"/><path d="M9 7.25v3.5M9 12.9v.1"/>',
  bell: '<path d="M4.5 12.5V8a4.5 4.5 0 0 1 9 0v4.5l1.25 1.5H3.25Z"/><path d="M7.25 15.5a1.9 1.9 0 0 0 3.5 0"/>',
  chat: '<path d="M3 3.75h12v8.5H8.5L5.25 15v-2.75H3Z"/>',
  check: '<path d="m3.5 9.5 3.5 3.5 7.5-8"/>',
  close: '<path d="m4.5 4.5 9 9M13.5 4.5l-9 9"/>',
  code: '<path d="M6 5 2.5 9 6 13M12 5l3.5 4-3.5 4"/>',
  copy: '<rect x="6.5" y="6.5" width="8.5" height="8.5" rx="1.5"/><path d="M11.5 6.5V4.5A1.5 1.5 0 0 0 10 3H4.5A1.5 1.5 0 0 0 3 4.5V10a1.5 1.5 0 0 0 1.5 1.5h2"/>',
  edit: '<path d="M11.5 3.5 14.5 6.5 6.5 14.5 3 15l.5-3.5Z"/>',
  expand: '<path d="M3 7V3h4M11 3h4v4M15 11v4h-4M7 15H3v-4"/>',
  external: '<path d="M10.5 3H15v4.5M15 3 8.5 9.5"/><path d="M12.5 10.5V15H3V5.5h4.5"/>',
  eye: '<path d="M1.75 9S4.5 4 9 4s7.25 5 7.25 5-2.75 5-7.25 5S1.75 9 1.75 9Z"/><circle cx="9" cy="9" r="2"/>',
  gear: '<path d="M2.5 5.5h7M13.5 5.5h2M2.5 12.5h2M8.5 12.5h7"/><circle cx="11.5" cy="5.5" r="2"/><circle cx="6.5" cy="12.5" r="2"/>',
  grid: '<rect x="2.75" y="2.75" width="5" height="5" rx="1"/><rect x="10.25" y="2.75" width="5" height="5" rx="1"/><rect x="2.75" y="10.25" width="5" height="5" rx="1"/><rect x="10.25" y="10.25" width="5" height="5" rx="1"/>',
  home: '<path d="M3 8.25 9 3l6 5.25V15h-4v-4H7v4H3Z"/>',
  live: '<rect x="2" y="4" width="14" height="10" rx="1.75"/><path d="m7.75 7 3.25 2-3.25 2Z"/>',
  map: '<path d="M2.75 5 6.75 3.25l4.5 1.75 4-1.75V13l-4 1.75L6.75 13l-4 1.75Z"/><path d="M6.75 3.25V13M11.25 5v9.75"/>',
  pause: '<path d="M6 4v10M12 4v10"/>',
  people: '<circle cx="7" cy="6" r="2.5"/><path d="M2 14.5c.4-2.6 2.3-4 5-4s4.6 1.4 5 4M11.5 3.7a2.5 2.5 0 0 1 0 4.6M13.5 11c1.4.6 2.3 1.8 2.5 3.5"/>',
  pin: '<path d="M6.5 2.75h5M7.25 2.75v4L5 9.5h8L10.75 6.75v-4M9 9.5v5.75"/>',
  play: '<path d="M5.5 3.5v11l9-5.5Z"/>',
  plus: '<path d="M9 3.5v11M3.5 9h11"/>',
  person: '<circle cx="9" cy="6" r="3"/><path d="M3.25 15.25c.5-3 2.6-4.5 5.75-4.5s5.25 1.5 5.75 4.5"/>',
  reload: '<path d="M15 9a6 6 0 1 1-1.76-4.24L15 6.5"/><path d="M15 2.75V6.5h-3.75"/>',
  restore: '<path d="M7 3v4H3M11 3v4h4M15 11h-4v4M7 15v-4H3"/>',
  search: '<circle cx="8" cy="8" r="4.75"/><path d="m11.5 11.5 3.75 3.75"/>',
  shield: '<path d="M9 2.5 14.5 4.5V9c0 3.2-2.2 5.3-5.5 6.5C5.7 14.3 3.5 12.2 3.5 9V4.5Z"/><path d="m6.5 8.75 1.9 1.9 3.2-3.5"/>',
  sound: '<path d="M9.5 3.75 5.75 6.75H3a1 1 0 0 0-1 1v2.5a1 1 0 0 0 1 1h2.75l3.75 3Z"/><path d="M12.6 6.4a3.6 3.6 0 0 1 0 5.2M14.7 4.4a6.5 6.5 0 0 1 0 9.2"/>',
  soundOff: '<path d="M9.5 3.75 5.75 6.75H3a1 1 0 0 0-1 1v2.5a1 1 0 0 0 1 1h2.75l3.75 3Z"/><path d="m12.5 6.75 4 4.5M16.5 6.75l-4 4.5"/>',
  tag: '<path d="M3 3.5h5.75L15.25 10 10 15.25 3 8.75Z"/><path d="M6.25 6.5v.1"/>',
  trend: '<path d="M2.75 13 7 8.5l2.75 2.75L15.25 5"/><path d="M11.25 5h4v4"/>',
} as const;

export type IconName = keyof typeof PATHS;

/** Decorative: the button around it carries the name in its text, title or aria-label. */
export function icon(name: IconName): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const attributes = {
    viewBox: '0 0 18 18',
    class: 'btn-svg',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '1.7',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  };
  for (const [key, value] of Object.entries(attributes)) svg.setAttribute(key, value);
  svg.innerHTML = PATHS[name];
  return svg;
}
