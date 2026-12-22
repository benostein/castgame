// Small pieces the room screens and the games share, so the same thing looks the same everywhere.

import { h } from './client.js';
import { icon } from './icons.js';

/** A trophy and how many games they've won in this room, or null if none yet. */
export function winsTag(player) {
  if (!player?.wins) return null;
  return h('span.wins', { role: 'img', 'aria-label': `${player.wins} ${player.wins === 1 ? 'win' : 'wins'}` },
    icon('trophy'), String(player.wins));
}

/** "Ann", "Ann and Bob", "Ann, Bob and Cy" */
export function listNames(names) {
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0] || '';
}

/** Who won, as a heading. `names` in the order to show them, with "You" for whoever's reading. */
export function resultTitle(names) {
  if (!names.length) return 'Nobody scored';
  if (names.length > 1) return `${listNames(names)} tie`;
  return `${names[0]} ${names[0] === 'You' ? 'win' : 'wins'}`;
}

/** "Last game: Ann won Crosstiles", or '' if there hasn't been one. `you` is who's reading. */
export function lastGameLine(room, you) {
  if (!room.last) return '';
  const names = [...room.last.winners]
    .sort((a, b) => (b === you) - (a === you))
    .map((id) => (id === you ? 'you' : room.players.find((p) => p.id === id)?.name || 'Someone'));
  return `Last game: ${listNames(names)} won ${room.last.game}`;
}

/** What someone who isn't in this game is told. */
export function watchingLine(state) {
  const self = state.room.players.find((p) => p.id === state.you);
  return self?.next ? "You're watching this one. You'll be in the next." : "You're watching this one.";
}

/**
 * One setting on the setup screen. The host gets the choices as buttons. Everyone else gets the
 * answer as plain text, so nothing looks like it could be tapped.
 */
export function optionRow(label, choices, value, canEdit, onPick) {
  return h('div.row',
    h('span', label),
    canEdit
      ? h('div.choices', choices.map(([choice, text]) =>
        h(`button${choice === value ? '.on' : ''}`, { 'aria-pressed': String(choice === value), onclick: () => onPick(choice) }, text)))
      : h('span.value', choices.find(([choice]) => choice === value)?.[1] ?? ''));
}
