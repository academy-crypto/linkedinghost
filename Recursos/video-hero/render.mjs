// Renderizador do vídeo hero: abre scene.html no Chromium (Playwright),
// desenha frame a frame em tempo virtual (determinístico) e salva PNGs;
// depois chama ffmpeg para empacotar em WebM (VP9).
//
// Uso: node Recursos/video-hero/render.mjs
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
// playwright existe no store do pnpm mas não foi içado para a raiz; resolve direto.
const { chromium } = await import(
  new URL(
    '../../node_modules/.pnpm/playwright@1.62.1/node_modules/playwright/index.mjs',
    import.meta.url,
  ).href
).catch(() => import('playwright'));

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = join(HERE, 'frames');
const VIDEO = join(HERE, 'hero-bg.webm');
const SCENE = join(HERE, 'scene.html');
const FPS = 30;

rmSync(OUT_DIR, { recursive: true, force: true });
mkdirSync(OUT_DIR, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto('file:///' + SCENE.replace(/\\/g, '/'));
const { DURATION } = await page.evaluate(() => window.__scene);
const TOTAL = Math.round(DURATION * FPS);
console.log(`Duração ${DURATION}s @ ${FPS}fps → ${TOTAL} frames`);

const pad = (n) => String(n).padStart(4, '0');
const BATCH = 30; // frames por evaluate para reduzir round-trips
for (let start = 0; start < TOTAL; start += BATCH) {
  const end = Math.min(start + BATCH, TOTAL);
  const shots = await page.evaluate(
    ([s, e, fps]) => {
      const out = [];
      for (let i = s; i < e; i++) {
        window.__renderFrame(i / fps);
        out.push(document.getElementById('c').toDataURL('image/png'));
      }
      return out;
    },
    [start, end, FPS],
  );
  shots.forEach((dataUrl, k) => {
    const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
    writeFileSync(join(OUT_DIR, `f_${pad(start + k)}.png`), Buffer.from(b64, 'base64'));
  });
  console.log(`  frames ${start}–${end - 1} ok`);
}
await browser.close();

execFileSync('ffmpeg', [
  '-y',
  '-framerate', String(FPS),
  '-i', join(OUT_DIR, 'f_%04d.png'),
  '-c:v', 'libvpx-vp9',
  '-crf', '32', '-b:v', '0',
  '-pix_fmt', 'yuv420p',
  '-an',
  VIDEO,
], { stdio: 'inherit' });

rmSync(OUT_DIR, { recursive: true, force: true });
console.log(`\nVídeo gerado: ${VIDEO}`);
