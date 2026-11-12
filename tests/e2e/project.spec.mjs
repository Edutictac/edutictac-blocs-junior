// Cicle de vida del projecte: crear, guardar (IndexedDB) i tornar a obrir.
import { test, expect } from '@playwright/test';
import { watch, openHome, waitEditor, addBlock, projectThumbs, dbQuery } from './helpers.mjs';

test('un projecte nou amb un bloc es guarda i persisteix en recarregar', async ({ page }) => {
  const w = await watch(page);
  await openHome(page);
  await expect(projectThumbs(page)).toHaveCount(0);

  await page.click('#newproject');
  await waitEditor(page);
  // el lobby no mostra els projectes nous sense cap canvi
  await addBlock(page);
  await page.dispatchEvent('#flip', 'mousedown');
  await page.waitForURL(/home\.html/);
  await expect(projectThumbs(page)).toHaveCount(1);

  // l'escriptura a IndexedDB es diferida; recarregar ha de conservar el projecte
  await page.waitForTimeout(1000);
  await page.reload();
  await expect(page.locator('#newproject')).toBeVisible();
  await expect(projectThumbs(page)).toHaveCount(1);

  await projectThumbs(page).first().click();
  await waitEditor(page);
  expect(w.errors).toEqual([]);
});

test('obrir un repte no crea cap projecte fins que es modifica', async ({ page }) => {
  await watch(page);
  await page.goto('editor.html?pmd5=samples/JuniorWalks.txt&mode=storyStarter');
  await waitEditor(page);
  await openHome(page);
  await expect(projectThumbs(page)).toHaveCount(0);
});

test('un repte editat es guarda dins Reptes i no apareix a Els meus projectes', async ({ page }) => {
  await watch(page);
  await page.goto('home.html?place=reptes');
  const tile = page.locator('#samples .samplethumb').first();
  // el nom localitzat indica que ja te el gestor de clic assignat
  await expect(tile.locator('p')).toHaveText(/Junior camina/);
  await tile.click();
  await waitEditor(page);
  await addBlock(page);
  await page.dispatchEvent('#flip', 'mousedown');
  await page.waitForURL(/place=reptes/);

  // no apareix a la llista de projectes de l'usuari
  await openHome(page);
  await expect(projectThumbs(page)).toHaveCount(0);
  const rows = await dbQuery(page, 'select gallery from projects');
  expect(rows.map((r) => r.GALLERY)).toEqual(['reptes:samples/JuniorWalks.txt']);

  // la targeta queda marcada com a feta i reobrir-la reprén la còpia
  await page.goto('home.html?place=reptes');
  const done = page.locator('#samples .samplethumb.done').first();
  await expect(done).toBeVisible();
  await done.click();
  await waitEditor(page);
  expect(page.url()).toContain('mode=edit');
  expect(page.url()).not.toContain('storyStarter');
});
