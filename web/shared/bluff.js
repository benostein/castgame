// What games of bluffing share: everyone makes something up, picks the real one from all of them, and then
// the TV goes through who fell for what. Ballot.kt is the engine's half.
//
// `answers` is the list from the public view, each {text}, with {by, votes} once it's the reveal. The view also has
// `steps` (which answers the TV goes through, in order), `real` and `knew` (whoever typed the real one).

import { h } from './client.js';
import { icon } from './icons.js';
import { addStyle, createAnswerBox, listNames, msLeft, namesFor, playerOf, standingsWhen, timedReveal } from './ui.js';

// The reveal on the TV: a beat, then the answers one at a time, then another beat before the points go up.
// Ballot.kt leaves the same time for each, so change both together.
const LEAD_MS = 1500;
const EACH_MS = 4000;
const SETTLE_MS = 1000;
const timing = timedReveal({ lead: LEAD_MS, each: EACH_MS, settle: SETTLE_MS });

export const loadBluffStyle = () => addStyle(new URL('./bluff.css', import.meta.url));

/** True once the TV has been through every answer. Until then nobody's phone or score gives it away. */
export const revealed = (state) => state.public.phase !== 'reveal' || timing.done(state, state.public.steps.length);

/** How many of `steps` the TV has got to. */
export const stepsShown = (state) => (state.public.phase === 'reveal' ? timing.shown(state, state.public.steps.length) : 0);

/** Everyone with the scores it's fair to show right now, best first. */
export const standings = (state) => standingsWhen(revealed(state), state.public);

/** For a game's `cues`: each answer that fooled someone, then the real one. */
export function revealCues(p) {
  if (p.phase !== 'reveal' || !p.deadline) return [];
  const { each } = timing.times(p, p.steps.length);
  return each.map((at, i) => [i === each.length - 1 ? 'good' : 'play', at]);
}

/** Everyone who found the real one, whether they picked it or typed it. */
export const foundBy = (p, answers) => [...answers[p.real].votes, ...p.knew];

// ---------- Phone ----------

/** Says how much more fits once there's this little. */
const NEARLY_FULL = 15;

/**
 * Making one up: a box to type it in, then what's been sent with a way to change it, and who's still to go.
 *   saved()     what the host's phone has from whoever's reading, if anything
 *   changing()  whether that phone knows they're having another go
 *   send(text)  false if it couldn't be sent
 *   change()    says they are, so nobody goes on without the new one
 *   hint()      what to say until there's something in
 *   note        from createWaitingNote
 * and `label`, `placeholder`, `most` and `rows` are for the box. createWriting({...}) -> { el, update(state, left), tick(state) }
 */
export function createWriting({ saved, changing, send, change, hint, note, ...box }) {
  const kept = h('p.bluff-kept');
  const again = h('button.quiet', { onclick: () => { editing = true; render(); input.focus(); change(); } }, 'Change it');
  const { el: form, input } = createAnswerBox({
    button: 'Send',
    attrs: { autocapitalize: 'sentences', autocorrect: 'on', spellcheck: 'true' },
    ...box,
    act(text) {
      if (send(text) === false) return;
      input.blur();
      // The same as before, so there won't be any news of it.
      if (text.toLowerCase() === saved()?.toLowerCase()) { editing = false; render(); }
    },
  });
  input.addEventListener('input', render);
  let told = Boolean(changing());   // what the host's phone last said
  let editing = told;
  let late = false;
  let had = saved();
  let latest = [null, []];
  if (had) input.value = had;
  /** The box just stops at the end, so say it's coming. */
  function room() {
    const spare = box.most - input.value.length;
    return spare > NEARLY_FULL ? null : spare ? `Room for ${spare} more letter${spare === 1 ? '' : 's'}` : "That's all that fits";
  }
  function render() {
    const text = saved();
    if (text !== had) editing = false;
    had = text;
    if (told !== Boolean(changing())) editing = told = !told;
    const settled = Boolean(text) && !editing;
    kept.textContent = settled ? text : room() ?? hint();
    kept.classList.toggle('hint', !settled);
    again.hidden = !settled;
    form.hidden = settled;
    note.el.hidden = !settled;
    note.update(latest[0], settled ? latest[1] : []);
  }
  return {
    el: h('div.bluff-writing', h('div.bluff-row', kept, again), note.el, form),
    update(state, left) { latest = [state, left]; render(); },
    /** Out of time with something in the box: better that than nothing. */
    tick(state) {
      if (late || state.public.paused || msLeft(state) > 0) return;
      late = true;
      const text = input.value.trim();
      if (text && text !== saved()) send(text);
    },
  };
}

/** The answers to pick from, leaving out any that `can(i)` says they can't have. createVote(...) -> { el, show(picked) } */
export function createVote(answers, can, act) {
  const buttons = answers.map(({ text }, i) => [i, h('button.bluff-pick', { onclick: () => act(i) }, h('span', text), icon('check'))])
    .filter(([i]) => can(i));
  return {
    el: h('div.bluff-picks', buttons.map(([, el]) => el)),
    show(picked) {
      for (const [i, el] of buttons) {
        el.classList.toggle('on', i === picked);
        el.setAttribute('aria-pressed', String(i === picked));
      }
    },
  };
}

/** What whoever's reading got points for. Only what happened: the scores say who got none. */
export function howYouDid(state, answers) {
  const lines = [];
  if (foundBy(state.public, answers).includes(state.you)) lines.push('You found it');
  const own = answers.find(({ by }) => by.includes(state.you));
  if (own?.votes.length) lines.push(`You fooled ${listNames(namesFor(state, own.votes))}`);
  return lines;
}

// ---------- TV ----------

function names(state, ids) {
  return h(`div.bluff-names${ids.length > 3 ? '.many' : ''}`, ids.map((id) => {
    const { name, colour } = playerOf(state, id);
    return h(`span.seat-${colour}`, h('span.dot'), h('span.name', name));
  }));
}

/** An answer in big letters. `long` is how many of them it takes to need a smaller size. */
export const said = (text, long = 24) => h(`div.bluff-said${text.length > long ? '.long' : ''}`, text);

/**
 * One answer being gone through: who made it up and who fell for it, or that it's the real one. A game
 * that puts the real one up somewhere else leaves out `realLabel`, and this only says who found it.
 */
export function answerStep(state, answers, i, { realLabel, long } = {}) {
  const p = state.public;
  const { text, by, votes } = answers[i];
  if (i !== p.real) {
    return h('div.bluff-step',
      said(text, long),
      h('p', 'Fooled'), names(state, votes),
      by.length ? [h('p', 'Made up by'), names(state, by)] : h('p', 'Nobody made this one up. We did.'));
  }
  const found = foundBy(p, answers);
  const who = found.length ? [h('p', 'Found by'), names(state, found)] : h('p', 'Nobody found it');
  return realLabel ? h('div.bluff-step.real', h('p', realLabel), said(text, long), who) : h('div.bluff-step', who);
}
