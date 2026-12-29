// Pèrdua de treball: IndexedDB lent o bloquejat i recàrregues immediates.
import { test, expect } from '@playwright/test';
import { watch, openHome, waitEditor, addBlock, projectThumbs, dbQuery, buildSjr, importSjr } from './helpers.mjs';

// Alenteix les lectures d'IndexedDB. La pàgina decidix quant amb sessionStorage.
async function slowReads (page) {
  await page.addInitScript(() => {
    const real = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function (key) {
      const ms = Number(sessionStorage.getItem('test-lent') || 0);
      const request = real.call(this, key);
      if (!ms) return request;
      return {
        get result () { return request.result; },
        get error () { return request.error; },
        set onsuccess (fn) { request.onsuccess = () => setTimeout(() => fn.call(request), ms); },
        set onerror (fn) { request.onerror = fn; }
      };
    };
  });
}
const setSlow = (page, ms) => page.evaluate((v) => sessionStorage.setItem('test-lent', String(v)), ms);
const names = (page) => projectThumbs(page).locator('h4').allTextContents();

async function lobbyWithProject (page) {
  await openHome(page);
  await importSjr(page, await buildSjr());
  await expect(projectThumbs(page)).toHaveCount(1);
  await page.waitForTimeout(1000);
}

test('si IndexedDB tarda, el treball nou es guarda i no es perd el que hi havia', async ({ page }) => {
  const w = await watch(page);
  await slowReads(page);
  await lobbyWithProject(page);
  await setSlow(page, 9000);
  await page.goto('editor.html?pmd5=samples/JuniorWalks.txt&mode=storyStarter');
  await waitEditor(page);
  await expect(page.locator('#nostoragewarning')).toBeVisible();
  await addBlock(page);
  // quan el navegador respon, l'avís desapareix sol
  await expect(page.locator('#nostoragewarning')).toBeHidden({ timeout: 25000 });
  await setSlow(page, 0);
  await page.dispatchEvent('#flip', 'mousedown');
  await page.waitForURL(/home\.html/);
  await expect(projectThumbs(page)).toHaveCount(2);
  await page.reload();
  await expect(projectThumbs(page)).toHaveCount(2);
  expect(await names(page)).toContain('Prova personatge');
  expect(w.errors).toEqual([]);
});

test('si IndexedDB tarda, un projecte existent s\'obri amb el seu contingut', async ({ page }) => {
  await watch(page);
  await slowReads(page);
  await lobbyWithProject(page);
  const [{ ID }] = await dbQuery(page, 'select id from projects');
  await setSlow(page, 7000);
  await page.goto(`editor.html?pmd5=${ID}&mode=edit`);
  await expect(page.locator('.spritethumb .sname', { hasText: 'Boleta' })).toBeVisible({ timeout: 40000 });
  await expect(page.locator('#nostoragewarning')).toBeHidden({ timeout: 10000 });
});

test('si IndexedDB no respon mai, avisa amb dibuixos i el projecte seguix en la pestanya', async ({ page }) => {
  await watch(page);
  await page.addInitScript(() => { IDBObjectStore.prototype.get = () => ({}); });
  await page.goto('home.html');
  const warning = page.locator('#nostoragewarning');
  await expect(warning).toBeVisible({ timeout: 25000 });
  await expect(warning).toHaveAttribute('role', 'alert');
  await expect(warning.locator('svg').first()).toBeVisible();
  // tocar l'avís no el fa desaparéixer del tot
  await warning.click();
  await expect(warning).toBeVisible();

  await page.click('#newproject');
  await waitEditor(page);
  await addBlock(page);
  await page.dispatchEvent('#flip', 'mousedown');
  await page.waitForURL(/home\.html/);
  await expect(projectThumbs(page)).toHaveCount(1, { timeout: 25000 });
});

test('si falla l\'escriptura, avisa, ho reintenta i acaba guardant', async ({ page }) => {
  await watch(page);
  await page.addInitScript(() => {
    const real = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (sessionStorage.getItem('test-ple')) throw new DOMException('ple', 'QuotaExceededError');
      return real.apply(this, args);
    };
  });
  await openHome(page);
  await page.evaluate(() => sessionStorage.setItem('test-ple', '1'));
  await importSjr(page, await buildSjr());
  await expect(projectThumbs(page)).toHaveCount(1);
  await expect(page.locator('#nostoragewarning')).toBeVisible();
  await page.evaluate(() => sessionStorage.removeItem('test-ple'));
  await expect(page.locator('#nostoragewarning')).toBeHidden({ timeout: 20000 });
  await page.reload();
  await expect(projectThumbs(page)).toHaveCount(1);
});

test('recarregar just després de posar un bloc conserva el projecte nou', async ({ page }) => {
  const w = await watch(page);
  await openHome(page);
  await page.click('#newproject');
  await waitEditor(page);
  await addBlock(page);
  await page.reload();
  await waitEditor(page);
  await expect(page.locator('.scripts .block, .scripts canvas').first()).toBeAttached();
  await openHome(page);
  await expect(projectThumbs(page)).toHaveCount(1);
  const [{ JSON: json }] = await dbQuery(page, 'select json from projects');
  const project = JSON.parse(json);
  const sprite = project['page 1'][project['page 1'].sprites[0]];
  expect(sprite.scripts.flat(2).length).toBeGreaterThan(0);
  expect(w.errors).toEqual([]);
});

test('tancar la pestanya just després de posar un bloc conserva el projecte', async ({ page, context }) => {
  await watch(page);
  await openHome(page);
  await page.click('#newproject');
  await waitEditor(page);
  await addBlock(page);
  await page.close({ runBeforeUnload: true });
  const other = await context.newPage();
  await watch(other);
  await openHome(other);
  await expect(projectThumbs(other)).toHaveCount(1);
  // la còpia de seguretat no es queda en el dispositiu una vegada guardat
  await expect.poll(() => other.evaluate(() => localStorage.getItem('blocsjunior-pendent'))).toBeNull();
});

test('un projecte creat al lobby mentre IndexedDB tarda s\'ajunta amb els guardats', async ({ page }) => {
  const w = await watch(page);
  await slowReads(page);
  await lobbyWithProject(page);
  await setSlow(page, 8000);
  await page.goto('home.html');
  await expect(page.locator('#newproject')).toBeVisible({ timeout: 20000 });
  await expect(projectThumbs(page)).toHaveCount(0);
  await page.click('#newproject');
  await waitEditor(page);
  await addBlock(page);
  await expect(page.locator('#nostoragewarning')).toBeHidden({ timeout: 25000 });
  await setSlow(page, 0);
  await page.dispatchEvent('#flip', 'mousedown');
  await page.waitForURL(/home\.html/);
  await expect(projectThumbs(page)).toHaveCount(2);
  const rows = await dbQuery(page, 'select name, json from projects where deleted = \'NO\' order by id');
  expect(rows).toHaveLength(2);
  expect(rows[0].NAME).toBe('Prova personatge');
  expect(rows[0].JSON).toContain('Boleta');
  expect(rows[1].JSON).toContain('scripts');
  expect(w.errors).toEqual([]);
});

test('el lobby mostra els projectes guardats quan IndexedDB contesta tard', async ({ page }) => {
  await watch(page);
  await slowReads(page);
  await lobbyWithProject(page);
  await setSlow(page, 7000);
  await page.goto('home.html');
  await expect(page.locator('#nostoragewarning')).toBeVisible({ timeout: 20000 });
  await expect(projectThumbs(page)).toHaveCount(1, { timeout: 20000 });
});

test('recarregar just després de canviar un repte reprén la còpia', async ({ page }) => {
  await watch(page);
  await page.goto('editor.html?pmd5=samples/JuniorWalks.txt&mode=storyStarter&gallery=reptes');
  await waitEditor(page);
  await addBlock(page);
  await page.reload();
  await waitEditor(page);
  expect(page.url()).toMatch(/pmd5=\d+&mode=edit/);
  const rows = await dbQuery(page, 'select gallery from projects');
  expect(rows.map((r) => r.GALLERY)).toEqual(['reptes:samples/JuniorWalks.txt']);
});

test('recarregar mentre el projecte es carrega no el fa malbé', async ({ page }) => {
  await watch(page);
  await lobbyWithProject(page);
  const [before] = await dbQuery(page, 'select id, json from projects');
  for (const ms of [50, 200, 400, 700]) {
    await page.goto(`editor.html?pmd5=${before.ID}&mode=edit`, { waitUntil: 'commit' });
    await page.waitForTimeout(ms);
  }
  await openHome(page);
  const after = await dbQuery(page, 'select id, json from projects');
  expect(after).toEqual([before]);
});

test('en deixar de tocar, el projecte es guarda sol', async ({ page }) => {
  await watch(page);
  await openHome(page);
  await page.click('#newproject');
  await waitEditor(page);
  await addBlock(page);
  await expect.poll(async () => (await dbQuery(page, 'select json from projects'))[0].JSON, { timeout: 8000 }).toContain('page 1');
});

test('obrir un projecte que ja no existix torna al lobby', async ({ page }) => {
  await watch(page);
  await page.goto('editor.html?pmd5=999&mode=edit');
  await page.waitForURL(/home\.html/);
  await expect(page.locator('#newproject')).toBeVisible();
});
