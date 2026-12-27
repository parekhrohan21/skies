// Moving sky behind the forecast: stars, cloud, rain, snow, lightning.
export function createScene(canvas) {
  const g = canvas.getContext('2d'), calm = matchMedia('(prefers-reduced-motion: reduce)');
  let W = 0, H = 0, bits = [], raf = 0, last = 0, flash = 0, s = null, on = false;
  const rnd = (a, b) => a + Math.random() * (b - a);
  function size() {
    const d = Math.min(devicePixelRatio || 1, 2);
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = W * d; canvas.height = H * d; g.setTransform(d, 0, 0, d, 0, 0);
  }
  function build() {
    bits = [];
    if (!s) return;
    const { code = 0, alt = 20, cloud = 0, wind = 0 } = s, area = Math.min(1.8, (W * H) / 330000);
    const snow = (code >= 71 && code <= 77) || code === 85 || code === 86, sleet = [56, 57, 66, 67, 68].includes(code), rain = code >= 51 && !snow;
    if (alt < -5 && code < 3) for (let i = 0; i < 110 * area * (1 - cloud / 140); i++) bits.push({ k: 'star', x: rnd(0, W), y: rnd(0, H * 0.75), r: rnd(0.4, 1.4), p: rnd(0, 6.3) });
    if (code >= 1) for (let i = 0, n = code === 1 ? 3 : code === 2 ? 5 : 9; i < n; i++) bits.push({ k: 'cloud', x: rnd(-W * 0.3, W), y: rnd(-40, H * 0.42), r: rnd(90, 210), v: rnd(2, 6) + wind / 8 });
    const heavy = [65, 82, 95, 96, 99, 75, 86].includes(code) ? 2 : [51, 53, 61, 71, 80].includes(code) ? 0.6 : 1;
    if (rain) for (let i = 0; i < 100 * heavy * area * (sleet ? 0.5 : 1); i++) bits.push({ k: 'rain', x: rnd(-60, W + 60), y: rnd(-H, H), l: rnd(9, 20), v: rnd(620, 960), a: rnd(0.14, 0.42) });
    if (snow || sleet) for (let i = 0; i < 90 * heavy * area; i++) bits.push({ k: 'snow', x: rnd(0, W), y: rnd(0, H), r: rnd(1, 3), v: rnd(28, 75), p: rnd(0, 6.3) });
  }
  function draw(ts, dt) {
    g.clearRect(0, 0, W, H);
    const { alt = 20, code = 0, wind = 0 } = s, tilt = Math.min(0.5, wind / 110), shade = Math.max(0, Math.min(1, (alt + 8) / 20));
    for (const b of bits) {
      if (b.k === 'star') { g.globalAlpha = 0.35 + 0.45 * Math.abs(Math.sin(ts / 1700 + b.p)); g.fillStyle = '#fff'; g.beginPath(); g.arc(b.x, b.y, b.r, 0, 7); g.fill(); }
      else if (b.k === 'cloud') {
        b.x += b.v * dt; if (b.x - b.r * 1.6 > W) b.x = -b.r * 1.6;
        const c = Math.round(90 + 150 * shade), q = g.createRadialGradient(0, 0, 0, 0, 0, b.r);
        q.addColorStop(0, `rgba(${c},${c + 6},${c + 14},.17)`); q.addColorStop(1, `rgba(${c},${c + 6},${c + 14},0)`);
        g.globalAlpha = 1; g.save(); g.translate(b.x, b.y); g.scale(1.6, 0.6); g.fillStyle = q; g.fillRect(-b.r, -b.r, b.r * 2, b.r * 2); g.restore();
      } else if (b.k === 'rain') {
        b.y += b.v * dt; b.x += b.v * tilt * dt; if (b.y > H) { b.y = -30; b.x = rnd(-W * tilt - 20, W); }
        g.globalAlpha = b.a; g.strokeStyle = '#cfe6ff'; g.lineWidth = 1.1; g.beginPath(); g.moveTo(b.x, b.y); g.lineTo(b.x + b.l * tilt, b.y + b.l); g.stroke();
      } else { b.y += b.v * dt; b.x += (Math.sin(ts / 1100 + b.p) * 12 + wind * 0.8) * dt; if (b.y > H) b.y = -5; if (b.x > W + 5) b.x = -5; g.globalAlpha = 0.75; g.fillStyle = '#fff'; g.beginPath(); g.arc(b.x, b.y, b.r, 0, 7); g.fill(); }
    }
    if (code >= 95 && !calm.matches) { if (Math.random() < dt / 9) flash = 0.3; if (flash > 0.01) { g.globalAlpha = flash; g.fillStyle = '#e8ecff'; g.fillRect(0, 0, W, H); flash *= 0.86; } }
    g.globalAlpha = 1;
  }
  function frame(ts) { const dt = Math.min(0.05, (ts - last) / 1000); last = ts; draw(ts, dt); raf = requestAnimationFrame(frame); }
  function go() { cancelAnimationFrame(raf); if (!on || !s || document.hidden) return; calm.matches ? draw(0, 0) : ((last = performance.now()), (raf = requestAnimationFrame(frame))); }
  addEventListener('resize', () => { if (on) { size(); build(); go(); } });
  document.addEventListener('visibilitychange', go);
  calm.addEventListener('change', go);
  return {
    show(next) { const key = JSON.stringify(next); if (on && s && JSON.stringify(s) === key) return; s = next; on = true; size(); build(); go(); },
    stop() { on = false; cancelAnimationFrame(raf); },
  };
}
