// The tick: three very short bursts, as in a real lever escapement (unlock,
// push, catch). Off until asked for.
export class Tick {
  #on = false; #ctx = null; #noise = null;
  get on() { return this.#on; }
  set on(v) {
    this.#on = v;
    if (!v || this.#ctx) return;
    const c = (this.#ctx = new AudioContext()), b = (this.#noise = c.createBuffer(1, c.sampleRate * 0.03, c.sampleRate)), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (c.sampleRate * 0.0035));
  }
  play(tock) {
    if (!this.#on || !this.#ctx || document.hidden) return;
    const c = this.#ctx, t = c.currentTime + 0.01;
    for (const [at, gain, f] of [[0, 0.1, 5200], [0.006, 0.06, 3600], [0.013, 0.26, tock ? 2700 : 3100]]) {
      const s = c.createBufferSource(), q = c.createBiquadFilter(), g = c.createGain();
      s.buffer = this.#noise; q.type = 'bandpass'; q.frequency.value = f; q.Q.value = 3.2; g.gain.value = gain;
      s.connect(q).connect(g).connect(c.destination); s.start(t + at);
    }
  }
}
