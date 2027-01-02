// Drives the light dome over Web MIDI (Chrome/Edge on Windows and Android): the dome's Arduino is a
// class-compliant USB MIDI device. Same protocol as ios/RelightCam/Capture/DomeMIDI.swift and
// ios/docs/dome-midi.md:
//   channel 1, Note On n (velocity = brightness 1..127) lights LED n (counted from 0), Note Off n turns it
//   off, CC 123 (All Notes Off) turns everything off. Never two LEDs at once.

const CH = 0;
/** What a computer lists as MIDI outputs of its own: these make sound, they are never the dome */
const OWN = /wavetable|midi mapper|midi through/i;
export const MAX_LEDS = 128;

export class DomeMIDI extends EventTarget {
  constructor() {
    super();
    this.access = null;
    this.outputs = [];
    this.selectedId = localStorage.getItem('dome.output') || null; // null = every output
    this.lit = null;
    this.lastError = null;
  }

  get supported() { return typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator; }

  /** Asks for MIDI permission (needs a user gesture on some browsers, and https). */
  async connect() {
    if (!this.supported) throw new Error('This browser has no Web MIDI. Use Chrome or Edge.');
    try { this.access = await navigator.requestMIDIAccess({ sysex: false }); } catch (e) {
      throw /NotAllowed|Security/.test(e.name) ? new Error('This page may not use MIDI devices yet. Allow that with the icon left of the web address, then connect again.') : e;
    }
    this.access.onstatechange = () => this.refresh();
    this.refresh();
  }

  refresh() {
    this.outputs = this.access ? [...this.access.outputs.values()].filter((o) => o.state !== 'disconnected' && !OWN.test(o.name ?? '')) : [];
    this.dispatchEvent(new Event('change'));
  }

  select(id) {
    this.selectedId = id || null;
    if (id) localStorage.setItem('dome.output', id); else localStorage.removeItem('dome.output');
    this.dispatchEvent(new Event('change'));
  }

  get targets() {
    return this.selectedId ? this.outputs.filter((o) => o.id === this.selectedId) : this.outputs;
  }

  get summary() {
    if (!this.access) return 'not connected';
    if (this.selectedId) return this.outputs.find((o) => o.id === this.selectedId)?.name ?? 'chosen device not connected';
    if (!this.outputs.length) return 'no MIDI device';
    return this.outputs.length === 1 ? this.outputs[0].name : `${this.outputs.length} devices`;
  }

  send(bytes) {
    const t = this.targets;
    for (const o of t) {
      try { o.send(bytes); } catch (e) { this.lastError = `MIDI send failed: ${e.message}`; }
    }
    return t.length;
  }

  ledOn(n, velocity = 127) {
    if (n < 0 || n >= MAX_LEDS) return;
    if (this.lit !== null && this.lit !== n) this.send([0x80 | CH, this.lit, 0]);
    this.send([0x90 | CH, n, Math.max(1, Math.min(127, velocity | 0))]);
    this.lit = n;
  }

  ledOff(n) {
    if (n < 0 || n >= MAX_LEDS) return;
    this.send([0x80 | CH, n, 0]);
    if (this.lit === n) this.lit = null;
  }

  allOff(ledCount = 0) {
    this.send([0xb0 | CH, 123, 0]);
    const top = Math.min(Math.max(ledCount, this.lit === null ? 0 : this.lit + 1), MAX_LEDS);
    for (let n = 0; n < top; n++) this.send([0x80 | CH, n, 0]);
    this.lit = null;
  }

  /**
   * Lights LEDs 0..count-1 one at a time and takes one photo per LED:
   * Note On → settle → wait for a frame exposed after the LED came on → shoot → Note Off.
   * Starts and ends with everything off.
   * @returns {'finished'|'cancelled'|'noFrames'}
   */
  async runSequence({ count, velocity, settleMS, waitLit, shoot, progress, signal }) {
    this.allOff(count);
    let reason = 'finished';
    for (let n = 0; n < Math.min(count, MAX_LEDS); n++) {
      if (signal?.aborted) { reason = 'cancelled'; break; }
      progress?.(n);
      this.ledOn(n, velocity);
      await sleep(Math.max(0, settleMS));
      if (signal?.aborted) { reason = 'cancelled'; break; }
      if (!(await waitLit())) { reason = signal?.aborted ? 'cancelled' : 'noFrames'; break; }
      await shoot(n);
      this.ledOff(n);
    }
    this.allOff(count);
    return reason;
  }

  /**
   * Lights LEDs from..count-1 by the clock, for a camera that isn't connected to this page. Every LED is on for
   * `seconds`; halfway, photo(n) says that it is time. The first photo comes `delay` seconds after the start and the
   * next ones exactly `seconds` apart, so a camera with the same start timer and interval keeps pace.
   * Ends with everything off. When it is cancelled, the LED that is on stays on.
   * @returns {'finished'|'cancelled'}
   */
  async runClock({ from = 0, count, velocity, seconds, delay, waiting, lit, photo, signal, now = () => performance.now(), wait = sleep }) {
    const every = seconds * 1000, first = now() + delay * 1000, end = Math.min(count, MAX_LEDS);
    const until = async (t, tell) => {
      for (let left = t - now(); left > 0 && !signal?.aborted; left = t - now()) {
        tell?.(Math.ceil((first - now()) / 1000));
        await wait(Math.min(left, 50));
      }
      return !signal?.aborted;
    };
    for (let n = from; n < end; n++) {
      const at = first + (n - from) * every;
      if (!(await until(at - every / 2, n === from ? waiting : null))) return 'cancelled';
      this.ledOn(n, velocity);
      lit?.(n);
      if (!(await until(at))) return 'cancelled';
      photo?.(n);
    }
    if (!(await until(first + (end - from) * every - every / 2))) return 'cancelled';
    this.allOff(count);
    return 'finished';
  }
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
