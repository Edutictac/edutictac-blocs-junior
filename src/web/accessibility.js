// Accessibilitat (junior): la interficie heretada son <div> amb imatges de fons, sense nom,
// ni rol, ni focus. Aquest modul posa nom als controls, els fa accessibles amb teclat i
// declara l'idioma. No canvia el codi heretat ni l'aspecte (nomes el focus de teclat).
import Localization from '../app/src/utils/Localization.js';
import { currentLang } from './lang.js';

// selector -> clau de traduccio
const LABELS = {
  // portada
  '#startcode': 'MY_PROJECTS',
  '#startreptes': 'CHALLENGES',
  '#gettings': 'A11Y_EXAMPLES',
  '#gear, #geartab': 'SELECT_LANGUAGE',
  // lobby
  '#logotab': 'A11Y_START',
  '#hometab': 'MY_PROJECTS',
  '#helptab': 'A11Y_EXAMPLES',
  '#reptestab': 'CHALLENGES',
  '#booktab': 'A11Y_GUIDES',
  '#tabicon': 'QUICK_INTRO',
  '#newproject': 'A11Y_NEW_PROJECT',
  '#importproject': 'SJR_IMPORT',
  // editor
  '#flip': 'A11Y_SAVE_EXIT',
  '#full': 'A11Y_FULLSCREEN',
  '#grid': 'A11Y_GRID',
  '#setbkg': 'A11Y_BACKGROUND',
  '#addtext': 'A11Y_TEXT',
  '#resetall': 'A11Y_RESET',
  '#go': 'A11Y_FLAG',
  '#projectinfo': 'A11Y_INFO',
  '.addsprite': 'A11Y_ADD_CHARACTER',
  '#emptypage': 'A11Y_ADD_PAGE',
  '#id_undo, #id_pundo': 'A11Y_UNDO',
  '#id_redo, #id_predo': 'A11Y_REDO',
  '.brush, #library_paintme': 'A11Y_PAINT',
  '.nextpage': 'A11Y_NEXT_PAGE',
  '.prevpage': 'A11Y_PREVIOUS_PAGE',
  // dialegs
  '.paintdone, .recorddone, #okbut, #donecheck': 'A11Y_DONE',
  '.cancelicon, #closeHelp': 'A11Y_CLOSE',
  '#infoboxShareButtonSave': 'SJR_EXPORT',
  '#id_record': 'A11Y_RECORD',
  '#id_stop': 'A11Y_STOP',
  '#id_play': 'A11Y_PLAY'
};

// controls que ja porten el text a la vista
const WITH_TEXT = '.projectthumb:not(#newproject):not(#importproject), .samplethumb, ' +
  '.localizationselect, .footer-nav li, .infoboxShareButton';

const CATEGORIES = ['TRIGGERING', 'MOTION', 'LOOKS', 'SOUND', 'CONTROL', 'END'];

const STYLE = '[data-a11y]:focus{outline:none}' +
  '[data-a11y]:focus-visible{outline:4px solid #1b5e20;outline-offset:2px;box-shadow:0 0 0 3px #fff}' +
  '@media (prefers-reduced-motion:reduce){.rays.spinme{animation:none!important;-webkit-animation:none!important}}';

function makeButton(el, label) {
  if (label && el.getAttribute('aria-label') !== label) el.setAttribute('aria-label', label);
  if (el.dataset.a11y) return;
  el.dataset.a11y = '';
  el.setAttribute('role', 'button');
  el.tabIndex = 0;
}

function apply() {
  const missing = Localization.localize('MY_PROJECTS');
  if (missing.startsWith('String missing')) return false; // encara no hi ha traduccions
  Object.keys(LABELS).forEach((selector) => {
    const label = Localization.localize(LABELS[selector]);
    document.querySelectorAll(selector).forEach((el) => makeButton(el, label));
  });
  document.querySelectorAll(WITH_TEXT).forEach((el) => makeButton(el));
  document.querySelectorAll('#selectors > div').forEach((el) => {
    if (typeof el.index === 'number') {
      makeButton(el, Localization.localize(`BLOCKS_${CATEGORIES[el.index]}_BLOCKS`));
    }
  });
  return true;
}

// Els controls heretats escolten el ratoli: Retorn i Espai fan un toc al centre.
function onKeyDown(e) {
  const el = e.target;
  if (!el || !el.dataset || el.dataset.a11y === undefined) return;
  if (e.key !== 'Enter' && e.key !== ' ') return;
  e.preventDefault();
  if (e.repeat) return;
  const r = el.getBoundingClientRect();
  const init = {
    bubbles: true, cancelable: true, view: window, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2
  };
  ['mousedown', 'mouseup', 'click'].forEach((type) => {
    if (el.isConnected) el.dispatchEvent(new MouseEvent(type, init));
  });
  // alguns controls canvien de lloc en el document (pantalla completa) i perden el focus
  if (el.isConnected && document.activeElement === document.body) el.focus();
}

export function installAccessibility() {
  document.documentElement.lang = currentLang();
  const style = document.createElement('style');
  style.textContent = STYLE;
  document.head.appendChild(style);
  document.addEventListener('keydown', onKeyDown);

  let timer = null;
  const schedule = () => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      if (!apply()) schedule();
    }, 200);
  };
  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
  schedule();
}
