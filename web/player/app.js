// The app around the host's page. The host sees the same page as everyone else, but inside the app,
// which can do what a page can't: cast to a TV, show the join code, stop hosting. It's `castgameApp`
// here and PageBridge in MainActivity.kt; change both together.
//
// In a browser there's no app: that's every guest, and the host on the dev server.

const bridge = window.castgameApp;

export const inApp = Boolean(bridge);

/**
 * tv: 'none' if this phone can't cast at all, 'off', 'connecting' or 'on'. wifi: whether others can
 * reach this phone. code: whether the join code is beside the game on the TV. bottom: how much of the bottom of the page is under the phone's own bar. A host in a browser has the dev page's TV next to them.
 */
export const status = () => (bridge ? JSON.parse(bridge.status()) : { tv: 'on', wifi: true });

export const ready = () => bridge?.ready();
export const cast = () => bridge?.cast();
export const invite = () => bridge?.invite();
export const about = () => bridge?.about();
export const stopHosting = () => bridge?.stop();

/** `changed` is called when the status is different, and `back` for the back button: true if it did something. */
export function listen({ changed, back }) {
  // The page goes under the bar, so a drawer reaches the edge, and leaves this much clear itself.
  const fit = () => {
    const { bottom } = status();
    if (bottom !== undefined) document.documentElement.style.setProperty('--safe-bottom', `${bottom}px`);
  };
  fit();
  window.castgameAppChanged = () => { fit(); changed(); };
  window.castgameBack = back;
}
