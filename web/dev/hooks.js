// The dev server adds this to the player page (see DevTools.kt); phones never get it. It lets
// /dev/, which shows the page in a frame, fill in the name and cut the connection.
//
// A plain script in <head>, so it's in place before the page opens its socket.

if (window.parent !== window) {
  const sockets = new Set();
  const RealSocket = window.WebSocket;
  let offline = false;

  window.WebSocket = class extends RealSocket {
    constructor(...args) {
      super(...args);
      sockets.add(this);
      this.addEventListener('close', () => sockets.delete(this));
      this.addEventListener('message', (event) => {
        const msg = JSON.parse(event.data);
        if (msg.t !== 'joined') return;
        window.castgameDev.id = msg.id;
        window.parent.castgameSeated?.(new URLSearchParams(location.search).get('p'), msg.secret);
      });
      // Closing before it opens looks the same to the page as a server it can't reach.
      if (offline) this.close();
    }
  };

  window.castgameDev = {
    /** This seat's player id, once it has one. */
    id: null,
    setOffline(value) {
      offline = value;
      if (offline) sockets.forEach((s) => s.close());
    },
    /** Sends a message as this player. */
    send(msg) {
      for (const s of sockets) {
        if (s.readyState === RealSocket.OPEN) return s.send(JSON.stringify(msg));
      }
    },
  };

  // Runs after the page's own script, so the join form is there if this seat is new.
  document.addEventListener('DOMContentLoaded', () => {
    const name = new URLSearchParams(location.search).get('name');
    const form = document.querySelector('form.join');
    if (!name || !form) return;
    form.querySelector('input').value = name;
    form.requestSubmit();
  });
}
