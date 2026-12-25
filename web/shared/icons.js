// The few icons the pages use, drawn here so there's no icon font or library to load.
// All on a 24px grid with a 2px round stroke, coloured by the text they sit in.

const PATHS = {
  check: 'M5 12.5l4.5 4.5L19 7',
  x: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  back: 'M15 5l-7 7 7 7',
  pencil: 'M4 20l1-4.5L16.5 4a2.1 2.1 0 013 0l.5.5a2.1 2.1 0 010 3L8.5 19zM14 6.5l3.5 3.5',
  crown: 'M4 18h16M4.5 15L3 7.5l5 3.5 4-6 4 6 5-3.5-1.5 7.5z',
  trophy: 'M8 4h8v5.500a4 4 0 01-8 0zM8 6H4.500c0 2.800 1.300 4.500 3.900 4.800M16 6h3.500c0 2.800-1.300 4.500-3.900 4.800M12 13.500V17M8.500 20c0-1.700 1.500-3 3.500-3s3.500 1.300 3.500 3z',
  more: 'M5.500 12h.01M12 12h.01M18.500 12h.01',
  people: 'M9 4.5a3.5 3.5 0 110 7 3.5 3.5 0 010-7zM2.5 19.5c0-3 2.6-5 6.5-5s6.5 2 6.5 5M15.5 4.800a3.5 3.5 0 010 6.400M18 14.900c2.200.7 3.5 2.300 3.5 4.6',
  cast: 'M2 16a4 4 0 014 4M2 12a8 8 0 018 8M2 8V6a2 2 0 012-2h16a2 2 0 012 2v12a2 2 0 01-2 2h-6M2 20h.01',
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM20 14v2M14 20h2M20 20h-1',
  shuffle: 'M3 7h3c2.2 0 3.4 1.1 4.5 3l3 4c1.1 1.9 2.3 3 4.5 3h3M3 17h3c1.2 0 2.1-.3 2.8-.9M15.2 7.9c.7-.6 1.6-.9 2.8-.9h3M18 4l3 3-3 3M18 14l3 3-3 3',
  sort: 'M7 4v16M3.500 16.500L7 20l3.500-3.500M14 6h7M14 12h5M14 18h3',
  swap: 'M7 20V4M3 8l4-4 4 4M17 4v16M13 16l4 4 4-4',
  undo: 'M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 010 11H11',
  pass: 'M5 5.5l9 6.5-9 6.5zM19 5v14',
  zoomIn: 'M10.5 3.5a7 7 0 110 14 7 7 0 010-14zM20.5 20.5l-5-5M10.5 7.5v6M7.5 10.5h6',
  zoomOut: 'M10.5 3.5a7 7 0 110 14 7 7 0 010-14zM20.5 20.5l-5-5M7.5 10.5h6',
};

const NS = 'http://www.w3.org/2000/svg';

/** icon('check') -> an inline <svg>. Decorative: label the button it sits in, not the icon. */
export function icon(name) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', `icon icon-${name}`);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', PATHS[name]);
  svg.append(path);
  return svg;
}
