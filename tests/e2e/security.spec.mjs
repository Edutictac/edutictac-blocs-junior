// Seguretat: contingut alié dins d'un .sjr i adreces manipulades.
import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import {
  watch, openHome, waitEditor, addBlock, projectThumbs, dbQuery, buildSjr, importSjr, CHARACTER
} from './helpers.mjs';

const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const PAYLOAD = '<img xmlns="http://www.w3.org/1999/xhtml" src="data:," onerror="top.__pwned=1"/>' +
  '<script>top.__pwned=2</script>' +
  `<image width="9" height="9" xlink:href="${PIXEL}" onload="top.__pwned=3"/>` +
  '<foreignObject width="9" height="9"><iframe xmlns="http://www.w3.org/1999/xhtml" srcdoc="&lt;script&gt;top.__pwned=4&lt;/script&gt;"/></foreignObject>' +
  '<animate attributeName="x" dur="1ms" onbegin="top.__pwned=5"/>';
const svg = (inner, attrs = '') => '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ' +
  `width="120" height="120" viewBox="0 0 120 120"${attrs}>${inner}</svg>`;
const BALL = '<circle cx="60" cy="60" r="50" fill="#e0301e"/>';
const EVIL_SVG = svg(BALL + PAYLOAD + `<g id="layer1" onclick="top.__pwned=6">${PAYLOAD}</g>`, ' onload="top.__pwned=7"');

const pwned = (page) => page.evaluate(() => window.__pwned);

test('un SVG amb codi dins d\'un .sjr no executa res', async ({ page }) => {
  await watch(page);
  await openHome(page);
  await importSjr(page, await buildSjr({
    edit: (d) => { d.json['page 1'].md5 = 'fonsdolent.svg'; },
    files: { [`project/characters/${CHARACTER}`]: EVIL_SVG, 'project/backgrounds/fonsdolent.svg': EVIL_SVG }
  }));
  await page.waitForTimeout(1500);
  expect(await pwned(page)).toBeUndefined();
  await expect(projectThumbs(page)).toHaveCount(1);

  await projectThumbs(page).first().click();
  await waitEditor(page);
  expect(await pwned(page)).toBeUndefined();

  // l'editor de pintura inserix els nodes de l'SVG en la pàgina
  await page.locator('.spritethumb.on .brush').dispatchEvent('mousedown');
  await expect(page.locator('#layer1 circle').first()).toBeAttached();
  await page.waitForTimeout(500);
  expect(await pwned(page)).toBeUndefined();
  await expect(page.locator('#layer1 iframe, #layer1 script, #layer1 img, #layer1 foreignObject')).toHaveCount(0);
});

test('un SVG amb comentaris i espais no penja l\'editor', async ({ page }) => {
  const w = await watch(page);
  await openHome(page);
  await importSjr(page, await buildSjr({
    files: {
      [`project/characters/${CHARACTER}`]:
        svg(`\n  <!-- u -->\n  <g>\n <!-- dos --> ${BALL}\n text solt <!-- tres -->\n</g>\n <!-- quatre -->\n`)
    }
  }));
  await expect(projectThumbs(page)).toHaveCount(1);
  await projectThumbs(page).first().click();
  await waitEditor(page);
  await expect(page.locator('#backdrop')).toBeHidden();
  expect(w.errors).toEqual([]);
});

test('un dibuix importat amb una imatge de fora no fa cap petició', async ({ page }) => {
  const w = await watch(page);
  await openHome(page);
  await importSjr(page, await buildSjr({
    files: {
      [`project/characters/${CHARACTER}`]: svg(BALL +
        '<image width="9" height="9" xlink:href="https://tercer.invalid/pixel.png"/>' +
        '<rect width="9" height="9" style="fill:url(https://tercer.invalid/a.svg#b)" filter="url(\'https://tercer.invalid/c.svg#d\')"/>')
    }
  }));
  await expect(projectThumbs(page)).toHaveCount(1);
  await projectThumbs(page).first().click();
  await waitEditor(page);
  await page.locator('.spritethumb.on .brush').dispatchEvent('mousedown');
  await expect(page.locator('#layer1 rect').first()).toBeAttached();
  await page.waitForTimeout(500);
  expect(w.external).toEqual([]);
});

test('un projecte ja guardat amb referències de fora no fa peticions ni trenca la llista', async ({ page }) => {
  const w = await watch(page);
  await openHome(page);
  await importSjr(page, await buildSjr());
  await expect(projectThumbs(page)).toHaveCount(1);
  await page.evaluate(() => {
    const run = (stmt) => window.tablet.database_stmt(JSON.stringify({ stmt, values: [] }));
    run('update projects set thumbnail = replace(thumbnail, \'1_\', \'https://tercer.invalid/1_\')');
    run('update projects set json = replace(replace(replace(json, \'"pop.mp3"\', \'"//tercer.invalid/so.mp3"\'), ' +
      '\'Cactus.svg\', \'https://tercer.invalid/c.svg\'), \'Desert.svg\', \'https://tercer.invalid/fons.png\')');
  });
  await page.waitForTimeout(1000);
  await page.reload();
  await expect(projectThumbs(page)).toHaveCount(1);
  await projectThumbs(page).first().click();
  await page.waitForURL(/editor\.html/);
  await page.waitForTimeout(2500);
  expect(w.external).toEqual([]);
});

test('un .sjr amb referències de fora es rebutja', async ({ page }) => {
  const w = await watch(page);
  await openHome(page);
  for (const edit of [
    (d) => { d.json['page 1']['Junior 1'].sounds.push('//tercer.invalid/so.mp3'); },
    (d) => { d.json['page 1']['Cactus 1'].md5 = 'https://tercer.invalid/c.svg'; },
    (d) => { d.json['page 1'].md5 = 'https://tercer.invalid/fons.png'; },
    (d) => { d.thumbnail.md5 = 'https://tercer.invalid/mini.png'; }
  ]) {
    const dialog = page.waitForEvent('dialog');
    await importSjr(page, await buildSjr({ edit }));
    await (await dialog).dismiss();
  }
  await page.reload();
  await expect(page.locator('#newproject')).toBeVisible();
  await expect(projectThumbs(page)).toHaveCount(0);
  expect(w.external).toEqual([]);
});

test('una adreça amb pmd5 alié no carrega res de fora', async ({ page }) => {
  const w = await watch(page);
  await page.goto('editor.html?pmd5=https://tercer.invalid/projecte.txt&mode=edit');
  await page.waitForTimeout(2500);
  expect(w.external).toEqual([]);
});

test('una adreça amb SQL en pmd5 no sobreescriu els projectes', async ({ page }) => {
  await watch(page);
  await openHome(page);
  await importSjr(page, await buildSjr());
  await expect(projectThumbs(page)).toHaveCount(1);
  await page.waitForTimeout(1000);
  // «id» és una expressió SQL certa en totes les files
  await page.goto('editor.html?pmd5=id&mode=edit');
  await page.waitForURL(/home\.html/);
  await expect(projectThumbs(page)).toHaveCount(1);
  await page.evaluate(() => window.iOS.setfield('projects', 'id', 'name', 'xafat'));
  const rows = await dbQuery(page, 'select name from projects where deleted = \'NO\'');
  expect(rows.map((r) => r.NAME)).toEqual(['Prova personatge']);
});

test('un .sjr que s\'expandix massa es rebutja sense crear cap projecte', async ({ page }) => {
  await watch(page);
  await openHome(page);
  const bomb = await buildSjr({ files: { 'project/sounds/gros.webm': Buffer.alloc(120 * 1024 * 1024) } });
  expect(bomb.length).toBeLessThan(1024 * 1024);
  const dialog = page.waitForEvent('dialog', { timeout: 20000 });
  await importSjr(page, bomb);
  await (await dialog).dismiss();
  await expect(projectThumbs(page)).toHaveCount(0);
  expect(await dbQuery(page, 'select count(*) n from projectfiles where md5 like \'gros%\'')).toEqual([{ n: 0 }]);
});

test('un .sjr no substituïx els dibuixos ni la veu que ja hi ha', async ({ page }) => {
  await watch(page);
  await openHome(page);
  await importSjr(page, await buildSjr({ files: { 'project/sounds/veu-propia.webm': 'original' } }));
  await expect(projectThumbs(page)).toHaveCount(1);
  const before = await dbQuery(page, 'select md5, contents from projectfiles order by md5');
  await importSjr(page, await buildSjr({
    files: { [`project/characters/${CHARACTER}`]: svg('<rect width="120" height="120"/>'), 'project/sounds/veu-propia.webm': 'canviat' }
  }));
  await expect(projectThumbs(page)).toHaveCount(2);
  const after = await dbQuery(page, 'select md5, contents from projectfiles order by md5');
  for (const row of before.filter((r) => r.MD5 !== 'homescroll.sjr')) expect(after).toContainEqual(row);
});

test('un .sjr amb un dibuix que no és SVG es rebutja sencer', async ({ page }) => {
  await watch(page);
  await openHome(page);
  const dialog = page.waitForEvent('dialog');
  await importSjr(page, await buildSjr({ files: { [`project/characters/${CHARACTER}`]: '<html/>' } }));
  await (await dialog).dismiss();
  await page.reload();
  await expect(page.locator('#newproject')).toBeVisible();
  await expect(projectThumbs(page)).toHaveCount(0);
});

test('un repte exportat i importat apareix en Els meus projectes', async ({ page }) => {
  await watch(page);
  await openHome(page);
  await importSjr(page, await buildSjr({ edit: (d) => { d.gallery = 'reptes:samples/JuniorWalks.txt'; } }));
  await expect(projectThumbs(page)).toHaveCount(1);
});

test('els noms i les rutes estranyes es tracten com a text', async ({ page }) => {
  const w = await watch(page);
  const HTML = '<img src=x onerror="top.__pwned=8">\'); drop table projects;--';
  await openHome(page);
  await importSjr(page, await buildSjr({
    edit: (d) => {
      d.name = HTML;
      const p = d.json['page 1'];
      p['Junior 1'].name = HTML;
      p['Text 1'].str = HTML;
      // la pàgina també té nom
      d.json.pages = [HTML];
      d.json.currentPage = HTML;
      d.json[HTML] = p;
      delete d.json['page 1'];
    },
    files: { '../../../characters/../../fora.svg': 'x', '/etc/passwd': 'x' }
  }));
  await expect(projectThumbs(page)).toHaveCount(1);
  await expect(projectThumbs(page).first().locator('h4')).toHaveText(HTML);
  await projectThumbs(page).first().click();
  await waitEditor(page);
  await expect(page.locator('.spritethumb.on .sname')).toHaveText(HTML);
  await page.click('#projectinfo');
  await page.waitForTimeout(500);
  expect(await pwned(page)).toBeUndefined();
  expect(w.errors).toEqual([]);
  expect(await dbQuery(page, 'select md5 from projectfiles where md5 like \'%fora%\' or md5 like \'%passwd%\'')).toEqual([]);
});

test('el filtre d\'SVG no canvia cap dibuix de la biblioteca', async ({ page }) => {
  const app = new URL('../../src/app/', import.meta.url);
  const source = readFileSync(new URL('src/utils/SafeSVG.js', app), 'utf8');
  await page.goto('icon.svg'); // qualsevol pàgina de l'origen sense l'aplicació
  await page.evaluate((code) => { window.parseSVG = new Function(`${code.replace('export function', 'function')}; return parseSVG;`)(); }, source);
  const files = ['svglibrary', 'samples'].flatMap((d) => readdirSync(new URL(d, app))
    .filter((f) => f.endsWith('.svg')).map((f) => [f, readFileSync(new URL(`${d}/${f}`, app), 'utf8')]));
  expect(files.length).toBeGreaterThan(100);
  const changed = await page.evaluate((list) => list.filter(([, text]) => {
    // el codi heretat ja llevava els espais entre elements; els comentaris no dibuixen res
    const str = text.replace(/>\s*</g, '><');
    const doc = new DOMParser().parseFromString(str, 'text/xml');
    const walker = doc.createTreeWalker(doc, NodeFilter.SHOW_COMMENT);
    const comments = [];
    while (walker.nextNode()) comments.push(walker.currentNode);
    comments.forEach((c) => c.remove());
    return new XMLSerializer().serializeToString(doc.documentElement) !==
      new XMLSerializer().serializeToString(window.parseSVG(str));
  }).map(([name]) => name), files);
  expect(changed).toEqual([]);
});

test('amb la CSP del servidor l\'aplicació funciona i el codi incrustat no s\'executa', async ({ page }) => {
  const conf = readFileSync(new URL('../../docker/nginx.conf', import.meta.url), 'utf8');
  const csp = conf.match(/Content-Security-Policy "([^"]+)"/)[1];
  await page.route(/\.html/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': csp } });
  });
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      (window.__csp = window.__csp || []).push(`${e.effectiveDirective} ${e.blockedURI}`);
    });
  });
  const violations = () => page.evaluate(() => window.__csp || []);
  const w = await watch(page);
  for (const url of ['index.html', 'gettingstarted.html', 'home.html?place=book', 'fitxes/ca/01-junior-camina.html']) {
    await page.goto(url);
    await page.waitForTimeout(700);
    expect(await violations(), url).toEqual([]);
  }
  await page.evaluate(() => { window.print = () => { window.__printed = true; }; });
  await page.click('button.print');
  expect(await page.evaluate(() => window.__printed)).toBe(true);

  await openHome(page);
  await importSjr(page, await buildSjr());
  await expect(projectThumbs(page)).toHaveCount(1);
  expect(await violations()).toEqual([]);
  await projectThumbs(page).first().click();
  await waitEditor(page);
  await addBlock(page);
  await page.click('#go');
  await page.waitForTimeout(500);
  expect(await violations()).toEqual([]);

  await page.evaluate(() => { document.body.insertAdjacentHTML('beforeend', '<img src="data:," onerror="window.__pwned=9">'); });
  await page.waitForTimeout(300);
  expect(await pwned(page)).toBeUndefined();
  expect(w.errors).toEqual([]);
});
