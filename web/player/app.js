// The app around the host's page. The host sees the same page as everyone else, but inside the app,
// which can do what a page can't: cast to a TV, show the join code, stop hosting. It's `castgameApp`
// here and PageBridge in MainActivity.kt; change both together.
//
// In a browser there's no app: that's every guest, and the host on the dev server. The app only ever
// opens the host's page, so whoever's `inApp` is the host.

const bridge = window.castgameApp;

export const inApp = Boolean(bridge);

/**
 * tv: 'none' if this phone can't cast at all, 'off', 'connecting' or 'on'. wifi: whether others can
 * reach this phone. code: whether the join code is beside the game on the TV. bottom: how much of the
 * bottom of the page is under the phone's own bar. A host in a browser has the dev page's TV next to them.
 *
 * Kept here rather than asked for each time, as a game can redraw many times a second.
 */
const ask = () => (bridge ? JSON.parse(bridge.status()) : { tv: 'on', wifi: true });
let current = ask();
export const status = () => current;

export const ready = () => bridge?.ready();
export const cast = () => bridge?.cast();
/** The TV's volume, and whether it plays music and sound effects. */
export const sound = () => bridge?.sound();
export const stopCasting = () => bridge?.stopCasting();
export const invite = () => bridge?.invite();
export const about = () => bridge?.about();
export const stopHosting = () => bridge?.stop();

/** `changed` is called when there's something new to draw, and `back` for the back button: true if it did something. */
export function listen({ changed, back }) {
  // The page goes under the bar, so a drawer reaches the edge, and leaves this much clear itself.
  const update = () => {
    const was = current;
    current = ask();
    const { tv, wifi, code, bottom } = current;
    if (bottom !== undefined) document.documentElement.style.setProperty('--safe-bottom', `${bottom}px`);
    return tv !== was.tv || wifi !== was.wifi || code !== was.code;
  };
  update();
  window.castgameAppChanged = () => { if (update()) changed(); };
  window.castgameBack = back;
}
