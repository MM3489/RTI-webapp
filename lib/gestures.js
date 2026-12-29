// Touch and mouse gestures of the viewers: one finger (or the left button) drags, two fingers pan and
// pinch, plus tap, double tap and long press. With a mouse: right button or Shift pans, the wheel zooms.

const HOLD = 450, DOUBLE = 260;

/**
 * handlers: began(p), moved(p, d), ended(p), pan(d), zoom(factor, p), tap(p), doubleTap(p), hold(p).
 * Points are [x, y] in CSS pixels from the element's top left. Returns a function that removes everything.
 */
export function gestures(el, on) {
  const pts = new Map();
  let mode = null, start = null, last = null, timer = null, tapTimer = null, lastTap = null;
  const at = (e) => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const minus = (a, b) => [a[0] - b[0], a[1] - b[1]];
  const pair = () => { const [a, b] = [...pts.values()]; return { c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], d: Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1])) }; };
  const stopDrag = (p) => { if (mode === 'drag') on.ended?.(p); };

  const down = (e) => {
    const p = at(e);
    try { el.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
    pts.set(e.pointerId, p);
    clearTimeout(timer);
    if (pts.size === 1) {
      start = last = p;
      mode = e.button === 2 || e.shiftKey ? 'pan' : 'wait';
      if (mode === 'wait' && on.hold) timer = setTimeout(() => { mode = 'held'; on.hold(start); }, HOLD);
    } else if (pts.size === 2) {
      stopDrag(last);
      mode = 'two';
      last = pair();
    }
  };
  const move = (e) => {
    if (!pts.has(e.pointerId)) return;
    const p = at(e);
    pts.set(e.pointerId, p);
    if (mode === 'two' && pts.size === 2) {
      const n = pair();
      on.pan?.(minus(n.c, last.c));
      on.zoom?.(n.d / last.d, n.c);
      last = n;
    } else if (mode === 'pan') {
      on.pan?.(minus(p, last));
      last = p;
    } else if (mode === 'wait' && Math.hypot(...minus(p, start)) > (e.pointerType === 'mouse' ? 3 : 8)) {
      clearTimeout(timer);
      mode = 'drag';
      on.began?.(start);
    }
    if (mode === 'drag') { on.moved?.(p, minus(p, last)); last = p; }
  };
  const up = (e) => {
    if (!pts.has(e.pointerId)) return;
    const p = at(e);
    pts.delete(e.pointerId);
    clearTimeout(timer);
    if (mode === 'wait' && e.type === 'pointerup') {
      if (lastTap && Math.hypot(...minus(p, lastTap)) < 30 && on.doubleTap) {
        clearTimeout(tapTimer);
        lastTap = null;
        on.doubleTap(p);
      } else {
        lastTap = p;
        tapTimer = setTimeout(() => { lastTap = null; on.tap?.(p); }, on.doubleTap ? DOUBLE : 0);
      }
    }
    stopDrag(p);
    mode = pts.size ? 'spent' : null; // the finger that stays down after a pinch does nothing
  };
  const wheel = (e) => { e.preventDefault(); on.zoom?.(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), at(e)); };
  const menu = (e) => e.preventDefault();
  const L = { pointerdown: down, pointermove: move, pointerup: up, pointercancel: up, wheel, contextmenu: menu };
  for (const k in L) el.addEventListener(k, L[k], k === 'wheel' ? { passive: false } : undefined);
  return () => { clearTimeout(timer); clearTimeout(tapTimer); for (const k in L) el.removeEventListener(k, L[k]); };
}
