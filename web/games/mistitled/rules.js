// How Mistitled goes, for anyone who hasn't played. See web/shared/example.js.

import { h } from '../../shared/client.js';
import { beside, drawing, row } from '../../shared/example.js';

export const rules = () => ["Draw something odd, then title everyone else's.", 'Fool people, and spot the real titles.'];

const CACTUS = 'M42 78V30C42 18 58 18 58 30V78M42 58H33C28 58 27 54 27 44M58 50H67C72 50 73 46 73 37';
const POT = 'M34 78H67L62 93H39ZM46 35v1M54 35v1M46 45Q50 40 54 45M80 24l4 4M84 18l5 2M20 28l-4 3M17 20l-5 1';
const SWEAT = 'M63 26q4 6 0 8q-4-2 0-8M36 22q3 5 0 7q-3-2 0-7';

export const example = () => beside(drawing([CACTUS, '#30a46c'], [POT], [SWEAT, '#0090ff']),
  row('Free Hugs'), row('A Nervous Cactus', h('em', 'Real')), row('Grandad on Holiday'));
