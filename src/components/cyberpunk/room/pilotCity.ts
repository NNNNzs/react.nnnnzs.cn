import * as THREE from 'three';
import type { HomepageSceneVariant } from '../theme';

/** 固定建筑轮廓和窗格，只按主题改变天空、雾色和亮灯分布。 */
export function createPilotCity(variant: HomepageSceneVariant) {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 1760;
  const ctx = canvas.getContext('2d')!;
  const day = variant === 'day';
  const sky = ctx.createLinearGradient(0, 0, 0, 1200);
  sky.addColorStop(0, day ? '#91c5ea' : '#060c26');
  sky.addColorStop(0.65, day ? '#d6edf6' : '#14325d');
  sky.addColorStop(1, day ? '#fff0d6' : '#664268');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const haze = ctx.createRadialGradient(490, 570, 25, 490, 570, 770);
  haze.addColorStop(0, day ? '#fff9e8' : '#3392ae66');
  haze.addColorStop(1, day ? '#fff5dc00' : '#217da500');
  ctx.fillStyle = haze;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  let seed = 3511;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const palette = day ? ['#bbcfda', '#94afc1', '#62849c'] : ['#20365a', '#152747', '#091731'];
  for (let layer = 0; layer < 3; layer++) {
    const step = 9 + layer * 7;
    for (let x = -30; x < canvas.width;) {
      const width = Math.floor((4 + random() * 6) * step);
      const top = Math.floor(825 + layer * 186 - random() ** 2 * 390);
      const side = Math.floor(width * (0.12 + random() * 0.2));
      ctx.fillStyle = palette[layer];
      ctx.fillRect(x, top, width, canvas.height - top);
      ctx.fillRect(x + side, top - 18, width * .42, 18);
      if (random() < .32) ctx.fillRect(x + side + 8, top - 78, 3, 60);
      ctx.fillStyle = day ? '#fff2ce60' : '#49b5d426';
      ctx.fillRect(x, top, side, canvas.height - top);
      if (random() < .26) {
        ctx.fillStyle = day ? '#f3f3ec80' : (layer === 1 ? '#43d2ef' : '#ed709d');
        ctx.fillRect(x + side, top + 4, width - side, 3);
      }
      for (let y = top + step; y < canvas.height; y += step * 1.35) {
        for (let col = x + side + 5; col < x + width - step; col += step) {
          const value = random();
          if (value < .62) continue;
          ctx.fillStyle = day ? '#e4f3f760' : value > .92 ? '#ffd797cc' : '#70cefc75';
          ctx.fillRect(col, y, step * .56, step * .5);
        }
      }
      x += width + Math.floor(random() * 15);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
