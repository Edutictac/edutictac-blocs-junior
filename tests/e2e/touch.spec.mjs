// Us amb els dits d'una criatura: palma recolzada, segon dit, mantindre premut, lliscar.
import { test, expect } from '@playwright/test';
import {
  watch, openHome, newProject, touch, center, scriptBlocks, seedProjects, dbQuery, projectThumbs,
} from './helpers.mjs';

test.skip(({ browserName }) => browserName !== 'chromium', 'els gestos tactils es simulen amb CDP');
test.use({ hasTouch: true, viewport: { width: 1024, height: 768 } });

const PALM = [60, 740, 7];
const countProjects = async (page) => (await dbQuery(page, 'select count(*) as N from projects'))[0].N;

test('amb la palma recolzada es poden arrossegar blocs i prémer la bandera', async ({ page }) => {
  const w = await watch(page);
  await newProject(page);
  const t = await touch(page);
  const block = [...await center(page.locator('#palette > div')), 1];

  await t.down(PALM);
  await t.down(PALM, block);
  await t.slide(block, [400, 640], [PALM]);
  await t.up();
  await expect.poll(() => scriptBlocks(page)).toEqual(['forward']);

  await page.evaluate(() => {
    const go = document.getElementById('go');
    const original = go.onmousedown;
    window.flagTaps = 0;
    go.onmousedown = (e) => { window.flagTaps += 1; original(e); };
  });
  await t.down(PALM);
  await t.down(PALM, [...await center(page.locator('#go')), 1]);
  await t.up();
  expect(await page.evaluate(() => window.flagTaps)).toBe(1);
  expect(w.errors).toEqual([]);
});

test('un segon dit no interromp l\'arrossegament d\'un bloc', async ({ page }) => {
  await watch(page);
  await newProject(page);
  const t = await touch(page);
  const from = await center(page.locator('#palette > div'));
  const middle = [from[0] + 40, from[1] + 40];
  await t.down(from);
  await t.slide(from, middle);
  await t.down(middle, [900, 300, 2]);
  await t.up([900, 300, 2]);
  await t.slide(middle, [400, 640]);
  await t.up();
  await expect.poll(() => scriptBlocks(page)).toEqual(['forward']);
});

test('amb la llista plena, un toc a «+» crea un sol projecte', async ({ page }) => {
  await watch(page);
  await openHome(page);
  await seedProjects(page, 20);
  await page.touchscreen.tap(...await center(page.locator('#newproject')));
  await page.waitForURL(/editor\.html/);
  await expect(page.locator('#go')).toBeVisible();
  expect(await countProjects(page)).toBe(21);
});

test('amb la llista plena, mantindre premut mostra la X i permet esborrar', async ({ page }) => {
  await watch(page);
  await openHome(page);
  await seedProjects(page, 20);
  const t = await touch(page);
  const thumb = projectThumbs(page).nth(2);
  const name = await thumb.locator('h4').textContent();
  await t.down(await center(thumb));
  await expect(thumb.locator('.closex')).toBeVisible();
  await t.up();
  expect(page.url()).toContain('home.html');

  await page.touchscreen.tap(...await center(thumb.locator('.closex')));
  await expect(projectThumbs(page)).toHaveCount(19);
  await expect(page.locator('.projectthumb h4', { hasText: new RegExp(`^${name}$`) })).toHaveCount(0);
  await page.waitForTimeout(300);
  expect(page.url()).toContain('home.html'); // el toc no obri el projecte que ocupa el lloc
});

test('lliscar el dit per damunt de «+» no crea cap projecte', async ({ page }) => {
  await watch(page);
  await openHome(page);
  const t = await touch(page);
  const from = await center(page.locator('#newproject'));
  await t.drag(from, [from[0] + 250, from[1] + 200]);
  await page.waitForTimeout(500);
  expect(page.url()).toContain('home.html');
  expect(await countProjects(page)).toBe(0);
});

test('si el gest es convertix en scroll, no obri el projecte ni mostra la X', async ({ page }) => {
  await watch(page);
  await openHome(page);
  await seedProjects(page, 20);
  const t = await touch(page);
  const thumb = projectThumbs(page).nth(2);
  const [x, y] = await center(thumb);
  await t.down([x, y]);
  await page.waitForTimeout(320);
  // Safari cancel·la el toc quan comença a lliscar la llista
  await t.slide([x, y], [x, y - 16], [], 2);
  await t.cancel();
  await page.waitForTimeout(700);
  expect(page.url()).toContain('home.html');
  await expect(thumb.locator('.closex')).toBeHidden();
});

test('l\'editor de pintura dibuixa amb el dit', async ({ page }) => {
  const w = await watch(page);
  await newProject(page);
  await page.touchscreen.tap(...await center(page.locator('.brush')));
  const shapes = page.locator('#layer1 > *');
  await expect(shapes).toHaveCount(1);
  await page.touchscreen.tap(...await center(page.locator('.tool.path')));
  const [x, y] = await center(page.locator('#workspacebkg'));
  const t = await touch(page);
  await t.drag([x - 150, y - 150], [x + 120, y - 130]);
  await expect(shapes).toHaveCount(2);
  expect(w.errors).toEqual([]);
});

test('en una tauleta menuda el número del bloc i els botons de gravar són fàcils de tocar', async ({ page }) => {
  await page.setViewportSize({ width: 962, height: 601 });
  await watch(page);
  await newProject(page);
  const t = await touch(page);
  await t.drag(await center(page.locator('#palette > div')), [300, 500]);
  const field = await page.locator('[id$=_scripts] .numfield').boundingBox();
  await page.touchscreen.tap(field.x + field.width / 2, field.y + field.height + 10);
  await expect(page.locator('.picokeyboard')).toBeVisible();
  for (const id of ['id_record', 'id_stop', 'id_play']) {
    const box = await page.locator(`#${id}`).evaluate((e) => [e.offsetWidth, e.offsetHeight]);
    expect(Math.min(...box)).toBeGreaterThanOrEqual(44);
  }
});
