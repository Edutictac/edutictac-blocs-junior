// Utilitats comunes de les proves E2E.
import { expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';

// Fixa l'idioma i recull errors de pagina i peticions fora de l'origen.
// L'unic origen extern permes es el giny de compte compartit d'EduTicTac Commons
// que la portada carrega expressament.
const ALLOWED_EXTERNAL = /^https:\/\/commons\.edutictac\.es\//;

export async function watch (page, lang = 'ca') {
  const errors = [];
  const external = [];
  await page.addInitScript((l) => {
    try { localStorage.setItem('localization', l); } catch (e) { /* sense emmagatzematge */ }
  }, lang);
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('request', (r) => {
    const url = r.url();
    if (!/^(data|blob):/.test(url) && !url.startsWith('http://127.0.0.1:') && !ALLOWED_EXTERNAL.test(url)) {
      external.push(url);
    }
  });
  return { errors, external };
}

export async function openHome (page) {
  await page.goto('home.html');
  await expect(page.locator('#newproject')).toBeVisible();
  await expect(page.locator('#importproject')).toBeVisible();
}

export async function waitEditor (page) {
  await page.waitForURL(/editor\.html/);
  await expect(page.locator('#projectinfo')).toBeVisible();
  await expect(page.locator('#go')).toBeVisible();
  // la cortina de càrrega tapa l'editor: un bloc arrossegat abans no arribaria enlloc
  await expect(page.locator('#backdrop')).toBeHidden();
  // deixa acabar la carrega asincrona de pagines i personatges
  await page.waitForTimeout(1500);
}

// Arrossega el primer bloc de la paleta a l'area de programes (marca el projecte com a canviat).
export async function addBlock (page) {
  const placed = page.locator('.scripts canvas');
  const before = await placed.count();
  await expect(page.locator('#palette > div').first()).toBeVisible();
  const block = await page.locator('#palette > div').first().boundingBox();
  const area = await page.locator('.scripts').first().boundingBox();
  const x = block.x + block.width / 2;
  const y = block.y + block.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 20, y + 20, { steps: 5 });
  await page.mouse.move(area.x + area.width / 3, area.y + area.height / 2, { steps: 10 });
  await page.mouse.up();
  await expect.poll(() => placed.count()).toBeGreaterThan(before);
}

// Projectes de l'usuari al lobby (sense les targetes «nou» i «importa»).
export const projectThumbs = (page) =>
  page.locator('#scrollarea .projectthumb:not(#newproject):not(#importproject)');

export function dbQuery (page, stmt) {
  return page.evaluate((s) => {
    const r = window.tablet.database_query(JSON.stringify({ stmt: s, values: [] }));
    return typeof r === 'string' ? JSON.parse(r) : r;
  }, stmt);
}

const FIXTURE_SJR = new URL('../fixtures/custom-character.sjr', import.meta.url).pathname;
export const CHARACTER = '684d2fe4d5619c650e4360eaae236987.svg';

// Construeix un .sjr de prova a partir del projecte de mostra.
// edit(data) canvia el data.json; files afig o substitueix entrades del zip.
export async function buildSjr ({ edit, files = {} } = {}) {
  const zip = await JSZip.loadAsync(readFileSync(FIXTURE_SJR));
  const data = JSON.parse(await zip.file('project/data.json').async('string'));
  if (edit) edit(data);
  zip.file('project/data.json', JSON.stringify(data));
  for (const [name, content] of Object.entries(files)) zip.file(name, content);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

export async function importSjr (page, buffer) {
  const chooser = page.waitForEvent('filechooser');
  await page.click('#importproject');
  await (await chooser).setFiles({ name: 'prova.sjr', mimeType: 'application/zip', buffer });
}
