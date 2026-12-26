// Guardar sense tornar a casa, pintar, idioma dels avisos, ajuda i accessibilitat.
import { test, expect } from '@playwright/test';
import { watch, openHome, newProject, waitEditor, addBlock, projectThumbs, dbQuery } from './helpers.mjs';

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
