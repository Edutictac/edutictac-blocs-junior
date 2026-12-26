// Gravacio de veu: guardar, recuperar, apagar el microfon i denegar el permis.
import { test, expect } from '@playwright/test';
import { watch, newProject, dbQuery, projectThumbs, waitEditor } from './helpers.mjs';

test.skip(({ browserName }) => browserName !== 'chromium', 'nomes Chromium te microfon simulat');
test.use({
  permissions: ['microphone'],
  launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] },
});

const openRecorder = async (page) => {
  await page.evaluate(() => {
    window.streams = [];
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (c) => {
      const s = await original(c);
      window.streams.push(s);
      return s;
    };
  });
  const press = (sel, n = 0) => page.locator(sel).nth(n).evaluate((e) => {
    const r = e.getBoundingClientRect();
    e.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 }));
  });
  await page.locator('#selectors > div').nth(4).locator('canvas, img').first().dispatchEvent('mousedown');
  await page.locator('#palette > div').nth(1).dispatchEvent('mousedown');
  await expect(page.locator('#recorddialog')).toHaveClass(/ in/);
  return press;
};
// reproduix el so gravat i diu si es pot sentir
const playRecorded = (page) => page.evaluate(async () => {
  const name = Object.keys(window.tablet.currentAudio).find((n) => n.endsWith('.webm'));
  if (!name) return 'cap so gravat';
  try {
    await window.tablet.currentAudio[name].play();
    return 'sona';
  } catch (e) { return e.name; }
});

test('prémer ✓ mentre es grava guarda el so, i sona en tornar a obrir el projecte', async ({ page }) => {
  const w = await watch(page);
  await newProject(page);
  const press = await openRecorder(page);
  await press('#id_record');
  await page.waitForTimeout(900);
  await press('.recorddone');
  await expect(page.locator('#recorddialog')).not.toHaveClass(/ in/);
  expect(await playRecorded(page)).toBe('sona');
  // el microfon queda apagat
  expect(await page.evaluate(() => window.streams.map((s) => s.getTracks()[0].readyState))).toEqual(['ended']);

  await page.dispatchEvent('#flip', 'mousedown');
  await page.waitForURL(/home\.html/);
  await expect(projectThumbs(page)).toHaveCount(1);
  const files = await dbQuery(page, "select CONTENTS from PROJECTFILES where MD5 like '%.webm'");
  expect(files).toHaveLength(1);
  expect(files[0].CONTENTS).not.toContain('data:'); // base64 net, com espera el .sjr
  await projectThumbs(page).first().click();
  await waitEditor(page);
  expect(await playRecorded(page)).toBe('sona');
  expect(w.errors).toEqual([]);
});

test('sense permís de micròfon es tanca el diàleg i no es crea cap bloc buit', async ({ page }) => {
  await watch(page);
  await newProject(page);
  const press = await openRecorder(page);
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('no', 'NotAllowedError'));
  });
  await press('#id_record');
  await expect(page.locator('#recorddialog')).not.toHaveClass(/ in/);
  await expect(page.locator('#palette > div')).toHaveCount(2); // «pop» i el microfon
});
