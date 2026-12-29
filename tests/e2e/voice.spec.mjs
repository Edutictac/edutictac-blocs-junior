// Veu: micròfon, guardat de la gravació i esborrat amb el projecte.
// Només en Chromium: és l'únic navegador de Playwright amb micròfon simulat.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { watch, openHome, waitEditor, projectThumbs, dbQuery, importSjr } from './helpers.mjs';

test.skip(({ browserName }) => browserName !== 'chromium', 'sense micròfon simulat');
test.use({
  launchOptions: async ({ browserName }, use) => use(browserName === 'chromium'
    ? { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] }
    : {})
});

// Recull els micròfons oberts; micDelay simula qui tarda a acceptar el permís.
async function spyMic (page, micDelay = 0) {
  await page.addInitScript((delay) => {
    window.__streams = [];
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (c) => {
      const stream = await real(c);
      if (delay) await new Promise((r) => setTimeout(r, delay));
      window.__streams.push(stream);
      return stream;
    };
  }, micDelay);
}
const micStates = (page) => page.evaluate(() => window.__streams.flatMap((s) => s.getTracks().map((t) => t.readyState)));
const voices = (page) => dbQuery(page, 'select md5, contents from projectfiles where md5 like \'%.webm\'');

async function newProjectAtSounds (page) {
  await openHome(page);
  await page.click('#newproject');
  await waitEditor(page);
  // la categoria verda (sons) és la quarta; el primer fill del selector és el fons
  await page.locator('#selectors > div').nth(4).locator('> *').first().dispatchEvent('mousedown');
  await page.waitForTimeout(300);
  await page.locator('#palette > div').last().dispatchEvent('mousedown');
  await expect(page.locator('#recorddialog')).toHaveClass(/\bin\b/);
}
const press = (page, sel) => page.locator(sel).dispatchEvent('mousedown');

const canPlay = (page, sound) => page.evaluate((name) => new Promise((resolve) => {
  const a = window.tablet.currentAudio[name];
  if (!a) { resolve('sense so'); return; }
  a.onplaying = () => resolve('sona');
  a.onerror = () => resolve('error');
  if (a.error) resolve('error');
  a.play().catch(() => resolve('error'));
}), sound);

// mantindre polsat mostra la creu d'esborrar
async function deleteFirst (page) {
  const thumb = projectThumbs(page).first();
  const box = await thumb.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(800);
  await page.mouse.up();
  await thumb.locator('.closex').click();
}

async function projectWithVoice (page) {
  await newProjectAtSounds(page);
  await press(page, '#id_record');
  await page.waitForTimeout(1200);
  await press(page, '#id_stop');
  await page.waitForTimeout(300);
  await press(page, '.recorddone');
  await expect.poll(async () => (await voices(page)).length).toBe(1);
  await page.waitForTimeout(500);
  await page.dispatchEvent('#flip', 'mousedown');
  await page.waitForURL(/home\.html/);
  await expect(projectThumbs(page)).toHaveCount(1);
  const [voice] = await voices(page);
  return voice;
}

test('el micròfon s\'apaga en parar la gravació', async ({ page }) => {
  const w = await watch(page);
  await spyMic(page);
  await newProjectAtSounds(page);
  await press(page, '#id_record');
  await page.waitForTimeout(1000);
  expect(await micStates(page)).toEqual(['live']);
  await press(page, '#id_stop');
  await expect.poll(() => micStates(page)).toEqual(['ended']);
  await press(page, '.recorddone');
  await expect.poll(async () => (await voices(page)).length).toBe(1);
  expect(w.external).toEqual([]);
  expect(w.errors).toEqual([]);
});

test('acceptar sense parar abans també guarda la veu i apaga el micròfon', async ({ page }) => {
  await watch(page);
  await spyMic(page);
  await newProjectAtSounds(page);
  await press(page, '#id_record');
  await page.waitForTimeout(1200);
  await press(page, '.recorddone');
  await expect.poll(async () => (await voices(page)).length).toBe(1);
  expect(await micStates(page)).toEqual(['ended']);
});

test('si el permís arriba quan ja s\'ha tancat el diàleg, el micròfon no es queda obert', async ({ page }) => {
  await watch(page);
  await spyMic(page, 1500);
  await newProjectAtSounds(page);
  await press(page, '#id_record');
  await page.waitForTimeout(300);
  await press(page, '.recorddone');
  await page.waitForTimeout(2500);
  expect(await micStates(page)).toEqual(['ended']);
});

test('la veu guardada torna a sonar, s\'exporta i s\'importa igual', async ({ page, browser }) => {
  await watch(page);
  await spyMic(page);
  const voice = await projectWithVoice(page);

  // la gravació guardada es pot tornar a sentir
  await projectThumbs(page).first().click();
  await waitEditor(page);
  expect(await canPlay(page, voice.MD5)).toBe('sona');

  // exportar inclou la veu
  await page.click('#projectinfo');
  await expect(page.locator('#infoboxShareButtonSave')).toBeVisible();
  const download = page.waitForEvent('download', { timeout: 15000 });
  await page.dispatchEvent('#infoboxShareButtonSave', 'mousedown');
  const sjr = readFileSync(await (await download).path());
  const zip = await JSZip.loadAsync(sjr);
  const audio = await zip.file(`project/sounds/${voice.MD5}`).async('nodebuffer');
  expect(audio.subarray(0, 4).toString('hex')).toBe('1a45dfa3'); // capçalera WebM

  // importar en un altre navegador conserva exactament els mateixos bytes
  const ctx = await browser.newContext({ serviceWorkers: 'block' });
  const other = await ctx.newPage();
  await watch(other);
  await openHome(other);
  await importSjr(other, sjr);
  await expect(projectThumbs(other)).toHaveCount(1);
  const [copy] = await voices(other);
  expect(copy.MD5).toBe(voice.MD5);
  expect(Buffer.from(copy.CONTENTS, 'base64').equals(audio)).toBe(true);
  await ctx.close();
});

test('les veus guardades per versions anteriors es recuperen', async ({ page }) => {
  await watch(page);
  const voice = await projectWithVoice(page);
  await page.evaluate((name) => window.tablet.database_stmt(JSON.stringify({
    stmt: 'update projectfiles set contents = \'data:audio/ogg; codecs=opus;base64,\' || contents where md5 = ?', values: [name]
  })), voice.MD5);
  expect(await page.evaluate((name) => window.tablet.io_getfile(name), voice.MD5)).toBe(voice.CONTENTS);
  await projectThumbs(page).first().click();
  await waitEditor(page);
  expect(await canPlay(page, voice.MD5)).toBe('sona');
});

test('esborrar un projecte esborra la seua veu, també dels bytes guardats', async ({ page }) => {
  await watch(page);
  const voice = await projectWithVoice(page);
  await deleteFirst(page);
  await expect(projectThumbs(page)).toHaveCount(0);
  expect(await voices(page)).toEqual([]);
  await page.waitForTimeout(1000);
  const found = await page.evaluate((needle) => new Promise((resolve) => {
    const open = indexedDB.open('blocsjunior');
    open.onsuccess = () => {
      const get = open.result.transaction('app').objectStore('app').get('db');
      get.onsuccess = () => resolve(new TextDecoder('latin1').decode(get.result).includes(needle));
    };
  }), voice.CONTENTS.slice(-300, -100));
  expect(found).toBe(false);
});

test('esborrar un projecte no toca la veu que usa un altre', async ({ page }) => {
  await watch(page);
  const voice = await projectWithVoice(page);
  await page.evaluate(() => window.tablet.database_stmt(JSON.stringify({
    stmt: 'insert into projects (name, json, deleted, version, thumbnail) select \'Còpia\', json, deleted, version, thumbnail from projects', values: []
  })));
  await page.waitForTimeout(1000);
  await page.reload();
  await expect(projectThumbs(page)).toHaveCount(2);
  await deleteFirst(page);
  await expect(projectThumbs(page)).toHaveCount(1);
  expect(await voices(page)).toEqual([voice]);
});

test('un projecte amb veu i dibuix propis fa l\'anada i tornada sense cap canvi', async ({ page, browser }) => {
  const w = await watch(page);
  await newProjectAtSounds(page);
  await press(page, '#id_record');
  await page.waitForTimeout(1200);
  await press(page, '.recorddone');
  await expect.poll(async () => (await voices(page)).length).toBe(1);
  await page.waitForTimeout(700);
  // un traç en l'editor de pintura
  await page.locator('.spritethumb.on .brush').dispatchEvent('mousedown');
  await expect(page.locator('#layer1 > *').first()).toBeAttached();
  await page.waitForTimeout(700);
  const box = await page.locator('#workspacebkg').boundingBox();
  await page.mouse.move(box.x + 60, box.y + 60);
  await page.mouse.down();
  await page.mouse.move(box.x + 140, box.y + 90, { steps: 8 });
  await page.mouse.move(box.x + 90, box.y + 160, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  await press(page, '#donecheck');
  await expect.poll(async () => (await dbQuery(page, 'select md5 from usershapes')).length).toBe(1);
  await page.waitForTimeout(1500);

  const unzip = async (p) => {
    await p.click('#projectinfo');
    await expect(p.locator('#infoboxShareButtonSave')).toBeVisible();
    const download = p.waitForEvent('download', { timeout: 15000 });
    await p.dispatchEvent('#infoboxShareButtonSave', 'mousedown');
    const sjr = readFileSync(await (await download).path());
    const zip = await JSZip.loadAsync(sjr);
    const files = {};
    for (const f of Object.values(zip.files)) if (!f.dir) files[f.name] = await f.async('base64');
    const data = JSON.parse(Buffer.from(files['project/data.json'], 'base64').toString());
    delete files['project/data.json'];
    return { sjr, files, data };
  };
  const first = await unzip(page);
  const folders = Object.keys(first.files).map((f) => f.split('/')[1]).sort();
  expect(folders).toEqual(['characters', 'sounds', 'thumbnails']);

  const ctx = await browser.newContext({ serviceWorkers: 'block' });
  const other = await ctx.newPage();
  const w2 = await watch(other);
  await openHome(other);
  await importSjr(other, first.sjr);
  await expect(projectThumbs(other)).toHaveCount(1);
  await projectThumbs(other).first().click();
  await waitEditor(other);
  const second = await unzip(other);
  expect(second.files).toEqual(first.files);
  expect(second.data.json).toEqual(first.data.json);
  expect(second.data.name).toBe(first.data.name);
  await ctx.close();
  expect([...w.errors, ...w2.errors]).toEqual([]);
});
