// Idioma de la interficie, amb el mateix criteri que app/src/utils/Localization.js.
// Fa falta abans que es carreguen les traduccions (avisos d'arrancada, <html lang>).
const SUPPORTED = ['ca', 'es', 'en'];

export function currentLang() {
  let saved = null;
  try {
    saved = window.localStorage.getItem('localization');
  } catch (e) { /* sense emmagatzematge */ }
  const lang = String(saved || navigator.language || '').toLowerCase().split('-')[0];
  return SUPPORTED.includes(lang) ? lang : 'ca';
}
