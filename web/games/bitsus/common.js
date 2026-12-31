// Bits of Bit Sus that phones and the TV both use.

import { addStyle } from '../../shared/ui.js';

export const loadStyle = (onLoad) => addStyle(new URL('./bitsus.css', import.meta.url), onLoad);

export const questionLine = (p) => `Question ${p.turn + 1} of ${p.turns}`;
