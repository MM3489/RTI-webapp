// The cloth on the start screen: a small damask, drawn from its threads. Ground and figure are the same
// colour and differ only in which threads lie on top, so the figure comes and goes with the light. That is
// also what an RTI of such a textile shows.

const SIZE = 480, THREAD = 3, V = [0, 0, 1];

/** 1 inside the figure: a pointed lozenge with a flower in it, repeated in half-drop */
function figure(u, v) {
  const at = (x, y) => {
    const a = Math.abs(x), b = Math.abs(y), r = Math.hypot(x, y * 0.8), t = Math.atan2(y * 0.8, x);
    const lozenge = a / 0.4 + b / 0.5, edge = lozenge > 0.82 && lozenge < 1;
    return edge || r < 0.2 * (0.62 + 0.38 * Math.abs(Math.cos(3 * t))) && r > 0.045;
  };
  const x = u - Math.floor(u) - 0.5, y = v - Math.floor(v) - 0.5;
  return at(x, y) || at(x - Math.sign(x) * 0.5, y - Math.sign(y) * 0.5);
}

export class Damask {
  constructor(canvas) {
    canvas.width = canvas.height = SIZE;
    this.g = canvas.getContext('2d');
    this.image = this.g.createImageData(SIZE, SIZE);
    const n = SIZE * SIZE;
    this.warp = new Uint8Array(n); this.side = new Float32Array(n); this.along = new Float32Array(n); this.shade = new Float32Array(n);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), N = SIZE / THREAD, tone = Array.from({ length: 2 * N + 2 }, () => 0.94 + 0.12 * rnd());
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const i = Math.floor(x / THREAD), j = Math.floor(y / THREAD), k = y * SIZE + x;
      const inside = figure((i / N) * 2, (j / N) * 1.6), step = (((i * 2 + j) % 5) + 5) % 5; // five-end satin
      const warp = inside ? step === 0 : step !== 0;
      const across = ((warp ? x : y) % THREAD + 0.5) / THREAD * 2 - 1, float = warp ? ((j + i * 2) % 5) - 2.5 + (y % THREAD) / THREAD : (((i * 2 + j) % 5) - 2.5 + (x % THREAD) / THREAD);
      this.warp[k] = warp ? 1 : 0;
      this.side[k] = across * 0.75; // slope of the round thread
      this.along[k] = -float * 0.035; // a float lies in a slight arch
      this.shade[k] = tone[warp ? i : N + j] * (1 - 0.3 * across ** 4);
    }
  }

  /** Draws the cloth under light from direction l (x right, y up, z to the viewer) */
  light(l) {
    const { warp, side, along, shade, image: { data } } = this, h = l.map((v, i) => v + V[i]), hl = Math.hypot(...h), [hx, hy, hz] = h.map((v) => v / hl), [lx, ly, lz] = l, gain = 1.15 + 0.75 * (1 - lz) ** 2; // low lights are set brighter, as in a real scan
    for (let k = 0, o = 0; k < warp.length; k++, o += 4) {
      const s = side[k], a = along[k], nx = warp[k] ? s : a, ny = warp[k] ? a : -s, q = 1 / Math.sqrt(1 + nx * nx + ny * ny);
      const diffuse = Math.max(0, (nx * lx + ny * ly + lz) * q);
      const along2 = warp[k] ? hy - a * hz : hx - a * hz, across = Math.max(0, (nx * hx + ny * hy + hz) * q); // silk: sharp along the thread, wide around it
      const gloss = Math.exp(-along2 * along2 * 26) * across * across * (0.25 + 0.75 * lz + 0.2), c = shade[k] * gain;
      data[o] = c * (26 + 140 * diffuse + 130 * gloss);
      data[o + 1] = c * (8 + 24 * diffuse + 78 * gloss);
      data[o + 2] = c * (16 + 46 * diffuse + 82 * gloss);
      data[o + 3] = 255;
    }
    this.g.putImageData(this.image, 0, 0);
  }
}
