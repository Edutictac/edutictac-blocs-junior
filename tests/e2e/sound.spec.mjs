// Sons: parar, tornar a posar i no deixar el programa penjat.
import { test, expect } from '@playwright/test';
import { watch, newProject } from './helpers.mjs';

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
