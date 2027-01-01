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

// Gestos tactils reals (nomes Chromium: usa el protocol de depuracio). Cada punt es [x, y, id].
export async function touch (page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', {
    type, touchPoints: points.map(([x, y, id = 0]) => ({ x, y, id })),
  });
  const down = (...points) => send('touchStart', points);
  const move = (...points) => send('touchMove', points);
  // sense punts, alça tots els dits; amb punts, nomes eixos
  const up = (...points) => send('touchEnd', points);
  const cancel = () => send('touchCancel', []);
  // mou el dit de «from» a «to»; «others» son dits que es queden quiets a la pantalla
  const slide = async (from, to, others = [], steps = 10) => {
    for (let i = 1; i <= steps; i++) {
      const at = (k) => from[k] + (to[k] - from[k]) * i / steps;
      await move(...others, [at(0), at(1), from[2] || 0]);
    }
  };
  const drag = async (from, to) => { await down(from); await slide(from, to); await up(); };
  return { down, move, up, cancel, slide, drag };
}

export async function center (locator) {
  const r = await locator.first().boundingBox();
  return [r.x + r.width / 2, r.y + r.height / 2];
}

// Tipus dels blocs de l'area de programacio visible, en ordre de creacio.
export const scriptBlocks = (page) => page.evaluate(() =>
  [...document.querySelectorAll('[id$=_scripts] > div')]
    .filter((e) => e.owner && e.owner.blocktype && !e.owner.isCaret).map((e) => e.owner.blocktype));

export async function newProject (page) {
  await openHome(page);
  await page.click('#newproject');
  await waitEditor(page);
}

// Afig projectes directament a la base de dades, per a provar un lobby ple.
export async function seedProjects (page, n) {
  await page.evaluate((count) => {
    for (let i = 0; i < count; i++) {
      window.tablet.database_stmt(JSON.stringify({
        stmt: 'insert into projects (name,version,deleted,json,thumbnail,mtime) values (?,?,?,?,?,?)',
        values: [`Prova ${i}`, 'iOSv01', 'NO', '{}',
          JSON.stringify({ md5: 'svglibrary/JuniorBot.svg', pagecount: 1 }), '1'],
      }));
    }
    return window.tablet.flushStorage();
  }, n);
  await page.reload();
  await expect(projectThumbs(page)).toHaveCount(n);
  await page.waitForTimeout(300);
}
