// Sons: parar, tornar a posar i no deixar el programa penjat.
import { test, expect } from '@playwright/test';
import { watch, openHome, newProject } from './helpers.mjs';

test('un so parat torna a començar des del principi', async ({ page }) => {
  await watch(page);
  await newProject(page);
  const time = await page.evaluate(() => {
    // el servidor de proves no permet saltar dins d'un so: se simula un a mitges
    const audio = { currentTime: 0.3, pause () {} };
    window.tablet.currentAudio['prova.wav'] = audio;
    window.tablet.io_stopsound('prova.wav');
    return audio.currentTime;
  });
  expect(time).toBe(0);
});

test('si el navegador bloqueja un so, el programa continua', async ({ page }) => {
  await watch(page);
  await newProject(page);
  const playing = await page.evaluate(async () => {
    const sound = window.ScratchAudio.projectSounds['pop.mp3'];
    window.tablet.currentAudio['pop.mp3'].play = () => Promise.reject(new DOMException('no', 'NotAllowedError'));
    sound.play();
    await new Promise((r) => setTimeout(r, 200));
    return !sound.done();
  });
  expect(playing).toBe(false);
});

test('una gravació de Safari (mp4) es reproduïx com a mp4 encara que es diga .webm', async ({ page }) => {
  await watch(page);
  await openHome(page);
  const types = await page.evaluate(() => {
    const type = (name, header) => {
      window.tablet.io_setmedianame(btoa(header), name, 'webm');
      window.tablet.io_registersound('', `${name}.webm`);
      return window.tablet.currentAudio[`${name}.webm`].src.split(';')[0];
    };
    return [type('safari', '\0\0\0\x1cftypiso5'), type('chrome', '\x1a\x45\xdf\xa3webm')];
  });
  expect(types).toEqual(['data:audio/mp4', 'data:audio/webm']);
});
