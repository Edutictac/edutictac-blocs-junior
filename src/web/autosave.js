// Guarda abans d'eixir de la pàgina i torna a pintar el lobby quan IndexedDB contesta tard.
import ScratchJr from '../app/src/editor/ScratchJr.js';
import Lobby from '../app/src/lobby/Lobby.js';
import { saveBeforeLeaving } from './storage/db.js';

let lastLeave = 0;

function leave() {
  // beforeunload, pagehide i visibilitychange solen arribar junts (no tots en tots els navegadors)
  if (Date.now() - lastLeave < 500) return;
  lastLeave = Date.now();
  if (window.scratchJrPage === 'editor') ScratchJr.saveQuietly();
  saveBeforeLeaving();
}

function refreshLobby() {
  const tab = ['home', 'reptes'].find((name) => {
    const el = document.getElementById(`${name}tab`);
    return el && /\bon\b/.test(el.className);
  });
  if (!tab) return;
  if (Lobby.busy) setTimeout(refreshLobby, 100);
  else Lobby.setPage(tab);
}

export function installAutosave() {
  window.addEventListener('beforeunload', leave);
  window.addEventListener('pagehide', leave);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') leave();
  });
  window.addEventListener('blocsjunior:recovered', () => {
    if (window.scratchJrPage === 'home') refreshLobby();
  });
}
