// junior: pont tactil (iOS, Android i qualsevol pantalla tactil).
//
// El codi hereditat de ScratchJr escolta events de ratoli (onmousedown /
// onmousemove / onmouseup). Els navegadors tactils nomes sintetitzen events de
// ratoli per a un toc (i iOS Safari ni tan sols de manera fiable), mai per a un
// arrossegament, de manera que sense este pont no es poden moure blocs. Este modul tradueix els gestos
// d'un sol dit a events de ratoli equivalents.
//
// Dos modes:
//  - "drag"  (editor, dialegs): traduccio en temps real (mousedown/move/up) i
//            preventDefault, perque l'arrossegament de blocs funcione.
//  - "scroll" (contenidors amb overflow): el gest es deixa passar perque
//     l'scroll natiu funcione; nomes si es un toc net es sintetitza un tap
//     complet (mousedown/mouseup/click) al final.
//
// Nomes es segueix un dit cada vegada. Les criatures recolzen la palma o l'altra ma
// en la pantalla, aixi que un dit quiet no bloqueja els altres:
//  - si el dit seguit ja arrossega, els dits nous s'ignoren;
//  - si encara no s'ha mogut, mana el dit nou (o el primer que comence a moure's).

import Events from '../app/src/utils/Events.js';

const MOVE_PX = 10; // marge perque un toc tremolos continue sent un toc
const HOLD_MS = 250; // en una llista amb scroll, temps per a considerar-ho "mantindre premut"

function hasMouseHandler(el) {
  // el full de l'editor de pintura escolta en window (Paint.detectGesture)
  if (el.closest && el.closest('#workspacebkg')) return true;
  let node = el;
  let depth = 0;
  while (node && node !== document && depth < 12) {
    if (node.onmousedown || node.onmouseup || node.onclick) return true;
    node = node.parentNode;
    depth += 1;
  }
  return false;
}

function isTextInput(el) {
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

function hasScrollableAncestor(el) {
  let node = el;
  while (node && node !== document) {
    if (node.nodeType === 1) {
      const style = window.getComputedStyle(node);
      const overflowY = style ? style.overflowY : '';
      if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight + 1) {
        return true;
      }
    }
    node = node.parentNode;
  }
  return false;
}

function dispatchMouse(target, type, touch) {
  const init = {
    bubbles: true,
    cancelable: true,
    view: window,
    detail: 1,
    button: 0,
    buttons: type === 'mouseup' ? 0 : 1,
    clientX: touch.clientX,
    clientY: touch.clientY,
    screenX: touch.screenX,
    screenY: touch.screenY
  };
  let event;
  try {
    event = new MouseEvent(type, init);
  } catch (e) {
    event = document.createEvent('MouseEvents');
    event.initMouseEvent(type, true, true, window, 1, touch.screenX, touch.screenY,
      touch.clientX, touch.clientY, false, false, false, false, 0, null);
  }
  target.dispatchEvent(event);
}

function hasTouch() {
  return ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
}

export function installTouchShim() {
  const forced = window.__forceTouchShim ||
    (typeof location !== 'undefined' && /[?&]touchshim=1/.test(location.search));
  // Nomes intercepta events tactils: en portatils amb pantalla tactil el ratoli continua igual.
  if (!forced && !hasTouch()) return false;

  // dits sobre elements interactius: id -> { target, mode, inici, ultim punt, moved, pressed }
  const fingers = new Map();
  let active = null;

  function press(f) {
    f.pressed = true;
    dispatchMouse(f.target, 'mousedown', f.start);
  }

  function activate(f) {
    active = f;
    if (f.mode === 'drag') press(f);
    else f.holdTimer = setTimeout(() => press(f), HOLD_MS);
  }

  // Deixa anar el dit actiu sense que compte com a toc.
  function abandon() {
    const f = active;
    active = null;
    if (!f) return;
    clearTimeout(f.holdTimer);
    if (!f.pressed) return;
    // en l'editor de pintura el mouseup tanca la forma a mitges; en la resta, seria un toc
    if (!f.target.closest('#paintframe')) {
      Events.cancelAll();
      Events.clearDragAndDrop();
    }
    dispatchMouse(document, 'mouseup', f.last);
  }

  function prevent(e) {
    if (e.cancelable) e.preventDefault();
  }

  document.addEventListener('touchstart', (e) => {
    // el navegador pot perdre un touchend: oblida els dits que ja no hi son
    const present = new Set(Array.from(e.touches, (t) => t.identifier));
    fingers.forEach((f, id) => { if (!present.has(id)) fingers.delete(id); });
    if (active && !present.has(active.id)) abandon();

    Array.from(e.changedTouches).forEach((touch) => {
      const target = touch.target;
      if (!target || isTextInput(target) || !hasMouseHandler(target)) return;
      const f = {
        id: touch.identifier,
        target,
        mode: hasScrollableAncestor(target) ? 'scroll' : 'drag',
        start: touch,
        last: touch,
        moved: false,
        pressed: false
      };
      fingers.set(f.id, f);
      if (f.mode === 'drag') prevent(e);
      if (active && active.moved) return;
      abandon();
      activate(f);
    });
  }, { capture: true, passive: false });

  document.addEventListener('touchmove', (e) => {
    Array.from(e.changedTouches).forEach((touch) => {
      const f = fingers.get(touch.identifier);
      if (!f) return;
      f.last = touch;
      const moving = Math.hypot(touch.clientX - f.start.clientX, touch.clientY - f.start.clientY) > MOVE_PX;
      if (moving && !f.moved) {
        f.moved = true;
        if (f !== active && !(active && active.moved)) {
          abandon();
          activate(f);
        }
        clearTimeout(f.holdTimer);
      }
      if (f.mode === 'drag') prevent(e);
      // mode scroll sense premer: deixem passar l'scroll natiu
      if (f === active && f.pressed) {
        dispatchMouse(f.target.isConnected ? f.target : document, 'mousemove', touch);
      }
    });
  }, { capture: true, passive: false });

  document.addEventListener('touchend', (e) => {
    Array.from(e.changedTouches).forEach((touch) => {
      const f = fingers.get(touch.identifier);
      if (!f) return;
      fingers.delete(touch.identifier);
      // sense aixo el navegador afig el seu propi clic i cada toc compta dos vegades
      if (f.mode === 'drag' || !f.moved) prevent(e);
      if (f !== active) return;
      active = null;
      clearTimeout(f.holdTimer);
      if (f.mode === 'scroll' && f.moved && !f.pressed) return;
      if (!f.pressed) press(f);
      const where = () => (f.target.isConnected ? f.target : document);
      if (f.moved) dispatchMouse(where(), 'mousemove', touch);
      dispatchMouse(where(), 'mouseup', touch);
      if (!f.moved && f.target.isConnected) dispatchMouse(f.target, 'click', touch);
    });
  }, { capture: true, passive: false });

  // El sistema interromp el gest (scroll natiu, notificacio, gest de l'iPad): mai es un toc.
  document.addEventListener('touchcancel', (e) => {
    Array.from(e.changedTouches).forEach((touch) => {
      const f = fingers.get(touch.identifier);
      if (!f) return;
      fingers.delete(touch.identifier);
      if (f !== active) return;
      // un arrossegament es deixa caure on estava; en una llista, el gest s'ha convertit en scroll
      if (f.mode === 'drag' && f.moved && f.pressed) {
        active = null;
        dispatchMouse(f.target.isConnected ? f.target : document, 'mouseup', f.last);
      } else {
        abandon();
      }
    });
  }, { capture: true, passive: false });

  // Mantindre premut es una accio de l'aplicacio (esborrar): sense menu del navegador.
  document.addEventListener('contextmenu', (e) => {
    if (fingers.size && !isTextInput(e.target)) e.preventDefault();
  }, true);

  window.__touchShimInstalled = true;
  return true;
}
