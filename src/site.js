// The site the game is embedded in. Only the CrazyGames build loads their SDK (see build.ps1); everywhere else this does nothing.
window.Site = (function () {
  'use strict';
  const sdk = window.CrazyGames && window.CrazyGames.SDK;
  let game = null, room = null, playing = false;
  const codeOf = (params) => { const c = params && params.room != null ? String(params.room).trim().toUpperCase() : ''; return /^[A-Z0-9]{5}$/.test(c) ? c : null; };
  const safely = (f) => { try { return f(); } catch (e) { console.warn('CrazyGames SDK:', e); return null; } }; // the SDK must never stop the game

  // Resolves to { room, instant } once the SDK answers. Never rejects.
  const ready = !sdk ? Promise.resolve({}) : Promise.resolve().then(() => sdk.init()).then(() => {
    if (sdk.environment === 'disabled') return {};
    game = sdk.game;
    safely(() => { sdk.data.getItem('taught'); api.data = sdk.data; }); // throws when the save is switched off on their portal
    if (api.data) safely(() => api.onData());
    safely(() => game.addJoinRoomListener((params) => { const c = codeOf(params); if (c) api.onJoin(c); }));
    if (room) report();
    if (playing) safely(() => game.gameplayStart());
    const mute = (s) => { api.muted = !!(s && s.muteAudio); api.onChange(); };
    safely(() => mute(game.settings));
    safely(() => game.addSettingsChangeListener(mute));
    return Promise.race([account(), new Promise((r) => setTimeout(r, 1000))]); // an invited player should join under their name
  }).then((off) => {
    if (off) return off;
    return { room: safely(() => codeOf(game.inviteParams)), instant: !!safely(() => game.isInstantMultiplayer) };
  }).catch((e) => { console.warn('CrazyGames SDK:', e); return {}; });

  async function account() {
    try {
      const user = sdk.user, named = (u) => { api.name = (u && u.username) || null; api.onChange(); };
      if (!user.isUserAccountAvailable) return;
      user.addAuthListener(named); // logging in; logging out reloads the page
      named(await user.getUser());
    } catch (e) { console.warn('CrazyGames SDK:', e); }
  }
  function report() { if (game) safely(() => game.updateRoom({ roomId: room.code, isJoinable: room.open, inviteParams: { room: room.code } })); }
  const api = {
    present: !!sdk, ready, onJoin() {}, onChange() {}, onData() {},
    data: null, // the player's save on the site: their account, or this browser for a guest
    name: null, // the player's CrazyGames username
    muted: false, // the site's own sound switch, stronger than ours
    playing(on) { // true while a game is being played, false in menus, dialogs and on the result
      if (on === playing) return;
      playing = on;
      if (game) safely(() => (on ? game.gameplayStart() : game.gameplayStop()));
    },
    inRoom(code, open) { room = { code, open }; report(); },
    left() { if (room && game) safely(() => game.leftRoom()); room = null; },
    async link(code) { // null when there is no SDK to make one
      try { return (await ready, game && (await game.inviteLink({ room: code }))) || null; } catch (e) { console.warn('CrazyGames SDK:', e); return null; }
    },
  };
  return api;
})();
