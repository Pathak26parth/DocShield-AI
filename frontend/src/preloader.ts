const overlay = document.querySelector<HTMLElement>('#preloader')!;
const root = document.getElementById('root')!;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const canvas = overlay.querySelector('canvas')!;
const ctx = canvas.getContext('2d');
const label = overlay.querySelector('.boot-meter span')!;
const counter = overlay.querySelector('output')!;
const skip = overlay.querySelector('button')!;
const start = performance.now();
let frame = 0;

try {
  const theme = localStorage.getItem('docshield-theme');
  document.documentElement.classList.toggle('light', theme ? theme === 'light' : matchMedia('(prefers-color-scheme: light)').matches);
} catch { /* Keep the default palette when storage is disabled. */ }

function resize() {
  canvas.width = overlay.clientWidth;
  canvas.height = overlay.clientHeight;
}

// Offset the rows in depth to form two rippling ribbons of light.
function drawWave(time: number) {
  if (!ctx) return;
  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = document.documentElement.classList.contains('light') ? '#08796f' : '#5eead4';
  const amplitude = Math.min(120, height * .15);
  for (let row = 0; row < 24; row++) {
    for (let x = 0; x < width; x += 8) {
      const u = x / width - .5;
      const wave = Math.sin(u * 11 + time + row * .09);
      const y = height * .46 + amplitude * (wave + (row - 12) * .055);
      ctx.globalAlpha = Math.min(1, Math.abs(u) * 3) * (.12 + .52 * Math.pow(Math.cos(x * .006 - time + row * .1), 8));
      ctx.fillRect(x, y, 1.6, 1.6);
    }
  }
}

function finish() {
  cancelAnimationFrame(frame);
  window.removeEventListener('resize', resize);
  root.inert = false;
  overlay.remove();
}

function tick(now: number) {
  const elapsed = Math.max(0, now - start);
  const ready = overlay.hasAttribute('data-ready');
  if (reduced.matches && ready) return finish();
  if (!reduced.matches) drawWave(elapsed / 700);
  // This tracks the intro timeline. Hold the last step for the route.
  const progress = Math.min(ready ? 100 : 96, Math.floor(elapsed / 26));
  counter.value = String(progress).padStart(3, '0') + '%';
  label.textContent = progress === 100 ? 'Ready' : progress > 65 ? 'Loading workspace' : progress > 30 ? 'Preparing interface' : 'Initializing';
  overlay.style.setProperty('--progress', String(progress / 100));
  if (progress === 100) {
    overlay.classList.add('boot-exit');
    setTimeout(finish, 950);
    return;
  }
  frame = requestAnimationFrame(tick);
}

root.inert = true;
resize();
window.addEventListener('resize', resize);
skip.onclick = finish;
frame = requestAnimationFrame(tick);
export {};
