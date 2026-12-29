// Avís quan no es pot guardar, pensat per a qui encara no llig: el dibuix que no entra en la
// caixa, una persona adulta a qui avisar i un botó redó per a tornar-ho a provar.
// Tocar l'avís el fa menut, però no el lleva mentre el problema continue.
const TEXTS = {
  ca: { failing: 'Encara no s’ha guardat. Avisa una persona adulta i no tanques esta pestanya.', waiting: 'Buscant el teu projecte…', ok: 'Guardat', retry: 'Torna-ho a provar' },
  es: { failing: 'Todavía no se ha guardado. Avisa a una persona adulta y no cierres esta pestaña.', waiting: 'Buscando tu proyecto…', ok: 'Guardado', retry: 'Volver a intentarlo' },
  en: { failing: 'Not saved yet. Tell a grown-up and do not close this tab.', waiting: 'Looking for your project…', ok: 'Saved', retry: 'Try again' }
};

const svg = (w, inner) => `<svg viewBox="0 0 ${w} 64" width="${w}" height="64" aria-hidden="true">${inner}</svg>`;
const DRAWING = '<rect x="4" y="14" width="36" height="36" rx="4" fill="#fff" stroke="#1f3d2b" stroke-width="3"/>' +
  '<circle cx="16" cy="26" r="4" fill="#f59f00"/><path d="M8 46l10-12 7 7 5-5 6 10z" fill="#2b8a3e"/>';
const BOX = '<path d="M72 28v24h40V28M66 28h52" fill="none" stroke="#1f3d2b" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/>';
const ARROW = '<path d="M46 32h12m-6-6 6 6-6 6" fill="none" stroke="#1f3d2b" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>';
const CROSS = '<path d="M78 8l28 28M106 8L78 36" stroke="#c0392b" stroke-width="8" stroke-linecap="round"/>';
const CHECK = '<path d="M76 24l12 12 20-26" fill="none" stroke="#2b8a3e" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>';
const DOTS = '<g fill="#f59f00"><circle cx="80" cy="16" r="5"/><circle cx="92" cy="16" r="5"/><circle cx="104" cy="16" r="5"/></g>';
const GROWNUP = '<g fill="#1f3d2b"><circle cx="20" cy="30" r="7"/><path d="M10 60V48q0-8 10-8t10 8v12z"/>' +
  '<circle cx="48" cy="13" r="9"/><path d="M34 60V36q0-11 14-11t14 11v24z"/></g>' +
  '<path d="M28 44l9-8" stroke="#f59f00" stroke-width="5" stroke-linecap="round"/>';
const RETRY = '<path d="M46 22a18 18 0 1 0 4 12" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round"/><path d="M50 10v14H36z" fill="#fff"/>';

const CSS = '#nostoragewarning{position:fixed;left:50%;bottom:8px;transform:translateX(-50%);z-index:2147483646;' +
  'display:flex;align-items:center;gap:16px;max-width:calc(100% - 16px);box-sizing:border-box;padding:8px 16px;' +
  'background:#fff;color:#1f3d2b;border:5px solid #c0392b;border-radius:20px;font:bold 15px "DejaVu Sans",sans-serif;' +
  'box-shadow:0 4px 16px rgba(0,0,0,.35);cursor:pointer}' +
  '#nostoragewarning.ok{border-color:#2b8a3e}#nostoragewarning.waiting{border-color:#f59f00}' +
  '#nostoragewarning svg{flex:none}#nostoragewarning p{margin:0;max-width:22em}' +
  '#nostoragewarning button{flex:none;width:64px;height:64px;padding:0;border:0;border-radius:50%;background:#1971c2;cursor:pointer}' +
  '#nostoragewarning button svg{width:52px;height:52px}' +
  '#nostoragewarning.small{left:8px;transform:none;padding:4px 8px}' +
  '#nostoragewarning.small .more{display:none}' +
  '#nostoragewarning.failing:not(.small) .state{animation:junior-warn 1.2s ease-in-out infinite}' +
  '@keyframes junior-warn{50%{transform:scale(1.12)}}' +
  '@media (prefers-reduced-motion:reduce){#nostoragewarning .state{animation:none!important}}';

let bar = null;
let current = 'ok';
let hideTimer = null;

function language() {
  let lang = 'ca';
  try { lang = localStorage.getItem('localization') || 'ca'; } catch (e) { /* sense emmagatzematge */ }
  return TEXTS[lang] ? lang : 'ca';
}

function build(onRetry) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  bar = document.createElement('div');
  bar.id = 'nostoragewarning';
  bar.setAttribute('role', 'alert');
  bar.innerHTML = '<span class="state"></span>' +
    `<span class="more grownup">${svg(66, GROWNUP)}</span><p class="more"></p>` +
    `<button type="button" class="more">${svg(64, RETRY)}</button>`;
  // l'editor escolta el ratolí en tota la finestra: que l'avís no moga blocs
  ['mousedown', 'mouseup', 'touchstart', 'touchend'].forEach((type) => bar.addEventListener(type, (e) => e.stopPropagation()));
  bar.addEventListener('click', () => bar.classList.toggle('small'));
  bar.querySelector('button').addEventListener('click', (e) => { e.stopPropagation(); onRetry(); });
  document.body.appendChild(bar);
}

export function setStorageState(state, onRetry) {
  if (state === current) return;
  if (!document.body) {
    document.addEventListener('DOMContentLoaded', () => setStorageState(state, onRetry), { once: true });
    return;
  }
  current = state;
  clearTimeout(hideTimer);
  if (!bar) build(onRetry);
  const t = TEXTS[language()];
  bar.className = state;
  bar.querySelector('.state').innerHTML = svg(122, DRAWING + ARROW + BOX + { failing: CROSS, waiting: DOTS, ok: CHECK }[state]);
  bar.querySelector('.grownup').style.display = state === 'failing' ? '' : 'none';
  bar.querySelector('p').textContent = t[state];
  const button = bar.querySelector('button');
  button.style.display = state === 'ok' ? 'none' : '';
  button.setAttribute('aria-label', t.retry);
  if (state === 'ok') hideTimer = setTimeout(() => { bar.remove(); bar = null; }, 2500);
}
