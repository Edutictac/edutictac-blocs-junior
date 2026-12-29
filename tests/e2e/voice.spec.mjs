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
