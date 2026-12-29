// A photo to pan and zoom, with drawings and draggable marks on top. Coordinates are photo pixels.

import { h, svg } from './dom.js';
import { gestures } from '../lib/gestures.js';

const MAX_ZOOM = 40;

export class Stage {
  /** draw(stage) returns the SVG elements to show, in screen coordinates: use stage.at() and stage.scale */
  constructor(W, H, draw) {
    Object.assign(this, { W, H, draw, zoom: 1, pan: [0, 0], marks: [] });
    this.img = h('img', { alt: '', draggable: 'false' });
    this.svg = svg('svg');
    this.markLayer = svg('g');
    this.el = h('div', { cls: 'stage-photo' }, this.img, this.svg);
    this.off = gestures(this.el, {
      moved: (_, d) => this.panBy(d), pan: (d) => this.panBy(d), zoom: (f, p) => this.zoomAt(f, p),
      doubleTap: () => { this.zoom = 1; this.pan = [0, 0]; this.render(); },
    });
    this.watch = new ResizeObserver(() => this.render());
    this.watch.observe(this.el);
  }

  setImage(url) { this.img.src = url; this.ready = true; this.render(); }

  get size() { return [this.el.clientWidth || 1, this.el.clientHeight || 1]; }
  get fit() { const [w, h_] = this.size; return Math.min(w / this.W, h_ / this.H); }
  get scale() { return this.fit * this.zoom; }
  get origin() { const [w, h_] = this.size, s = this.scale; return [(w - this.W * s) / 2 + this.pan[0], (h_ - this.H * s) / 2 + this.pan[1]]; }
  at([x, y]) { const o = this.origin, s = this.scale; return [o[0] + x * s, o[1] + y * s]; }

  panBy(d) { this.pan = [this.pan[0] + d[0], this.pan[1] + d[1]]; this.render(); }

  zoomAt(f, p) {
    const z = Math.min(MAX_ZOOM, Math.max(1, this.zoom * f)), k = z / this.zoom, [w, h_] = this.size;
    const c = [p[0] - w / 2, p[1] - h_ / 2];
    this.pan = [c[0] - (c[0] - this.pan[0]) * k, c[1] - (c[1] - this.pan[1]) * k];
    this.zoom = z;
    this.render();
  }

  /** Shows a circle of photo pixels around c, filling `share` of the smaller side */
  zoomTo(c, diameter, share = 0.7) {
    this.zoom = Math.min(MAX_ZOOM, Math.max(1, (share * Math.min(...this.size)) / diameter / this.fit));
    const s = this.scale;
    this.pan = [(this.W / 2 - c[0]) * s, (this.H / 2 - c[1]) * s];
    this.render();
  }

  /**
   * An element that can be dragged. moved([dx, dy]) gets the distance from where the drag started, in
   * photo pixels, so the finger doesn't have to cover the mark. Arrow keys move it by a pixel.
   */
  mark(el, label, begin) {
    el.setAttribute('tabindex', '0');
    el.setAttribute('role', 'slider');
    el.setAttribute('aria-label', label);
    let from = null, moved = null;
    el.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      el.setPointerCapture(e.pointerId);
      from = [e.clientX, e.clientY];
      moved = begin();
    });
    el.addEventListener('pointermove', (e) => { if (from) { const s = this.scale; moved([(e.clientX - from[0]) / s, (e.clientY - from[1]) / s]); this.render(); } });
    for (const n of ['pointerup', 'pointercancel']) el.addEventListener(n, () => { from = null; });
    el.addEventListener('keydown', (e) => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!d) return;
      e.preventDefault();
      begin()(d.map((v) => v * (e.shiftKey ? 10 : 1)));
      this.render();
    });
    this.markLayer.append(el);
    return el;
  }

  render() {
    if (!this.ready) return;
    const [ox, oy] = this.origin, s = this.scale;
    Object.assign(this.img.style, { width: `${this.W * s}px`, height: `${this.H * s}px`, transform: `translate(${ox}px, ${oy}px)` });
    this.svg.replaceChildren(...this.draw(this), this.markLayer);
  }

  close() { this.off(); this.watch.disconnect(); }
}
