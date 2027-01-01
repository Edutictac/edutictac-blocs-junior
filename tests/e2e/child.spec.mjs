// Guardar sense tornar a casa, pintar, idioma dels avisos, ajuda i accessibilitat.
import { test, expect } from '@playwright/test';
import { watch, openHome, newProject, waitEditor, addBlock, projectThumbs, dbQuery } from './helpers.mjs';

test('si la tauleta amaga la pàgina, el projecte nou queda guardat', async ({ page, context }) => {
  await watch(page);
  await newProject(page);
  await addBlock(page);
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForTimeout(1500);
  // una altra pestanya fa de «tornar a obrir l'aplicació»: la primera no ha eixit de l'editor
  const again = await context.newPage();
  await openHome(again);
  await expect(projectThumbs(again)).toHaveCount(1);
});

test('eixir de l\'editor de pintura no retalla Junior', async ({ page }) => {
  await watch(page);
  await newProject(page);
  await page.dispatchEvent('.brush', 'mousedown');
  await expect(page.locator('#layer1 > *')).toHaveCount(1);
  await page.waitForTimeout(300);
  await page.dispatchEvent('#donecheck', 'mousedown');
  await expect(page.locator('#paintframe')).toHaveClass(/disappear/);
  const rows = await dbQuery(page, 'select WIDTH, HEIGHT from USERSHAPES');
  for (const r of rows) {
    // Junior fa 151x253; retallat es quedava en 108x139
    expect(Number(r.WIDTH)).toBeGreaterThan(130);
    expect(Number(r.HEIGHT)).toBeGreaterThan(220);
  }
  expect(rows.length).toBe(1);
});

const ROTATE = { ca: 'Gira el dispositiu', es: 'Gira el dispositivo', en: 'Turn the device' };
for (const lang of Object.keys(ROTATE)) {
  test(`l'avís de girar i <html lang> usen l'idioma triat (${lang})`, async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await watch(page, lang);
    await page.goto('home.html');
    await expect(page.locator('#junior-rotate h1')).toHaveText(ROTATE[lang]);
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
  });
}

test('el «?» de la portada porta als exemples i el botó de reproduir obri la introducció', async ({ page }) => {
  await watch(page);
  await page.goto('index.html?back=yes');
  await expect(page.locator('#gettings')).toBeVisible();
  await page.dispatchEvent('#gettings', 'mousedown');
  await page.waitForURL(/place=help/);
  await expect(page.locator('#sample-0 p')).toHaveText('Sota el mar');
  await page.dispatchEvent('#tabicon', 'mousedown');
  await page.waitForURL(/QuickIntro/);
  await waitEditor(page);
});

const unnamed = (page) => page.evaluate(() => [...document.querySelectorAll('[role=button]')]
  .filter((e) => !(e.getAttribute('aria-label') || e.textContent).trim()
    || /missing/.test(e.getAttribute('aria-label') || '')).map((e) => e.id || e.className));

test('els controls de l\'editor tenen nom i funcionen amb teclat', async ({ page }) => {
  await watch(page);
  await newProject(page);
  await expect(page.getByRole('button', { name: 'Bandera verda' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Blocs de moviment' })).toBeVisible();
  expect(await unnamed(page)).toEqual([]);

  await page.getByRole('button', { name: 'Pantalla completa' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#stage')).toHaveClass(/fullscreen/);
  await page.keyboard.press('Enter');
  await expect(page.locator('#stage')).toHaveClass(/normal/);
});

test('un toc en una pestanya mentre el lobby carrega no es perd', async ({ page }) => {
  await watch(page);
  await openHome(page);
  await page.locator('#reptestab').click();
  await expect(page.locator('#reptestab')).toHaveClass('reptes on');
  await expect(page.locator('.samplethumb')).toHaveCount(6);
});

test('el lobby es pot usar amb teclat', async ({ page }) => {
  await watch(page);
  await openHome(page);
  await expect(page.getByRole('button', { name: 'Projecte nou' })).toBeVisible();
  expect(await unnamed(page)).toEqual([]);
  await page.getByRole('button', { name: 'Reptes' }).focus();
  await page.keyboard.press('Space');
  const first = page.getByRole('button', { name: '1. Junior camina' });
  await expect(first).toBeVisible();
  await first.focus();
  await page.keyboard.press('Enter');
  await waitEditor(page);
});
