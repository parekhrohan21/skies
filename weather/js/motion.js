// Short, interruptible movement. Everything here does nothing when the phone asks for reduced motion.
const calm = matchMedia('(prefers-reduced-motion: reduce)');
export const GLIDE = 'cubic-bezier(.22, 1, .36, 1)', SPRING = 'cubic-bezier(.3, 1.35, .5, 1)';
export const move = (el, frames, duration = 300, more = {}) => (!el || calm.matches ? null : el.animate(frames, { duration, easing: GLIDE, ...more }));
const onScreen = r => r.bottom > 0 && r.top < innerHeight && r.width > 0;

/** Where each visible card is now, for `settle` to move it from after a redraw. */
export const positions = els => new Map(els.map(el => [el.dataset.id, { el, r: el.getBoundingClientRect() }]).filter(([, x]) => onScreen(x.r)));
/** Cards glide to their new places. New ones rise in, or slide in sideways when `side` is -1 or 1. Removed ones shrink away. */
export function settle(before, els, side = 0) {
  if (calm.matches) return;
  let n = 0;
  const now = els.map(el => [el, el.getBoundingClientRect()]).filter(([, r]) => onScreen(r)), ids = new Set(els.map(el => el.dataset.id));
  for (const [el, r] of now) {
    const old = side ? null : before.get(el.dataset.id)?.r;
    if (!old) move(el, [{ opacity: 0, transform: side ? `translateX(${side * 60}px)` : 'translateY(22px) scale(.97)' }, { opacity: 1, transform: 'none' }], 360, { delay: 28 * n++, fill: 'backwards' });
    else if (Math.abs(old.top - r.top) > 1 || Math.abs(old.left - r.left) > 1) move(el, [{ transform: `translate(${old.left - r.left}px, ${old.top - r.top}px)` }, { transform: 'none' }], 340);
  }
  if (!side) for (const [id, { el, r }] of before) if (!ids.has(id)) {
    const ghost = el.cloneNode(true); ghost.removeAttribute('data-id'); ghost.inert = true; ghost.setAttribute('aria-hidden', 'true');
    ghost.style.cssText += `;position:fixed;margin:0;list-style:none;pointer-events:none;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`;
    document.body.append(ghost);
    move(ghost, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.9)' }], 220).finished.finally(() => ghost.remove()).catch(() => {});
  }
}

const cut = r => (r && onScreen(r) ? `inset(${Math.max(0, r.top)}px ${Math.max(0, innerWidth - r.right)}px ${Math.max(0, innerHeight - r.bottom)}px ${Math.max(0, r.left)}px round 28px)` : 'inset(30% 12% 30% 12% round 28px)');
/** The forecast grows out of its card. */
export function grow(el, rect, inner, foot) {
  [el, inner, foot].forEach(x => x.getAnimations().forEach(a => a.cancel()));
  move(el, [{ clipPath: cut(rect) }, { clipPath: 'inset(0 0 0 0 round 0px)' }], 420);
  move(inner, [{ opacity: 0, transform: 'translateY(26px) scale(.97)' }, { opacity: 1, transform: 'none' }], 400, { delay: 60, fill: 'backwards' });
  move(foot, [{ transform: 'translateY(90px)' }, { transform: 'none' }], 460, { delay: 90, fill: 'backwards', easing: SPRING });
}
/** And shrinks back into it. `done` is skipped if the forecast is opened again first. */
export function shrink(el, rect, inner, done) {
  const a = move(el, [{ clipPath: 'inset(0 0 0 0 round 0px)', opacity: 1 }, { opacity: 1, offset: .65 }, { clipPath: cut(rect), opacity: 0 }], 300, { fill: 'forwards' });
  if (!a) return done();
  move(inner, [{ opacity: 1 }, { opacity: 0 }], 160, { fill: 'forwards' });
  a.onfinish = () => { done(); a.cancel(); inner.getAnimations().forEach(x => x.cancel()); };
}
/** Things appear one after another. */
export const ripple = (els, dy = 10) => { if (!calm.matches) [...els].slice(0, 9).forEach((el, i) => move(el, [{ opacity: 0, transform: `translateY(${dy}px)` }, { opacity: 1, transform: 'none' }], 280, { delay: i * 18, fill: 'backwards' })); };
/** Numbers count to their new value. */
export function count(el, from, to, show) {
  if (!el || calm.matches || from === to || !Number.isFinite(from + to)) return;
  const t0 = performance.now(), step = t => { if (!el.isConnected) return; const k = Math.min(1, Math.max(0, (t - t0) / 320)); el.textContent = show(Math.round(from + (to - from) * (1 - (1 - k) ** 3))); if (k < 1) requestAnimationFrame(step); };
  el.textContent = show(from); requestAnimationFrame(step);
}
/** In every switch and list tab, the highlight slides to what was tapped, even if the tap redraws it. */
document.addEventListener('click', e => {
  const b = e.target.closest('.seg button, .chip'), was = b?.parentElement.querySelector('[aria-pressed=true]');
  if (!b || !was || was === b || calm.matches) return;
  const r = was.getBoundingClientRect(), sel = Object.entries(b.dataset).map(([k, v]) => `[data-${k}="${CSS.escape(v)}"]`).join('');
  requestAnimationFrame(() => {
    const to = [...document.querySelectorAll(`button${sel}[aria-pressed=true]`)].find(x => { const q = x.getBoundingClientRect(); return q.width && q.left < innerWidth && q.right > 0; });
    if (!to) return;
    const q = to.getBoundingClientRect();
    to.animate([{ transform: `translateX(${r.left + r.width / 2 - q.left - q.width / 2}px) scaleX(${r.width / q.width})` }, { transform: 'none' }], { duration: 340, easing: 'cubic-bezier(.3, 1.2, .4, 1)', pseudoElement: '::before' });
  });
}, true);
