// Paper friction only. No microphone, input node, audio file or music.
// Each fresh audio context is created by a click and disposed on mute/close.
"use strict";
const AtelierFoley = (() => {
  function contact(m, wetness) {
    const silent = { gain: 0, speed: 0, water: 0 };
    if (!m?.stroke.strands || m.pause || m.stroke.origin !== "simulated_study") return silent;
    const s = m.stroke, i = m.visible - 1, a = s.samples[i], b = s.samples[i+1];
    if (!a || !b || s.holds?.some(h => Math.abs(h.centre - m.elapsed) <= h.half)) return silent;
    let load = 0;
    for (const strand of s.strands) {
      const x = strand[i][3], y = strand[i+1][3];
      if (x && y) load += x + (y-x)*m.blend;
    }
    if (!load) return silent;
    const speed = Math.min(1, Math.hypot(a[0]-b[0], a[1]-b[1]) / Math.max(1, b[2]-a[2]) * 3.8);
    return { gain: Math.min(1, load / (150 * s.strands.length)) * Math.sqrt(speed),
      speed, water: Math.min(1, Math.max(0, wetness)) };
  }

  // This function is self contained so the worklet and Node control use
  // exactly the same low-level friction generator. AudioWorklet calls are
  // normally 128 samples, but always respect the actual buffer length.
  function friction(rate, seed) {
    let x = (seed | 0) || 17, y1 = 0, y2 = 0, last = 0, env = 0;
    return function fill(buffer, { gain, speed, water }) {
      const dry = 1-water;
      const radius = 0.57 + 0.25*dry;
      const resonance = 2*radius*Math.cos(2*Math.PI*(520 + 1620*dry + 840*speed) / rate);
      for (let k = 0; k < buffer.length; k++) {
        x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
        const noise = x / 2147483648;
        const shear = noise - last*(0.25 + dry*0.65);
        last = noise;
        const grain = (1-radius)*shear + resonance*y1 - radius*radius*y2;
        y2 = y1;
        y1 = grain;
        env += (gain-env) * (gain > env ? 0.0035 : 0.009);
        buffer[k] = Math.max(-0.08, Math.min(0.08, grain*env*(0.042 + 0.041*dry)));
      }
    };
  }

  function moduleSource() {
    return friction.toString() + `
      class PaperFriction extends AudioWorkletProcessor {
        constructor(options) {
          super();
          this.render = friction(sampleRate,options.processorOptions.seed);
          this.input = {gain:0,speed:0,water:0};
          this.deadline = 0;
          this.port.onmessage = e => {
            this.input = e.data;
            this.deadline = currentTime + 0.12;
          };
        }
        process(_, outputs) {
          if (currentTime > this.deadline) this.input.gain=0;
          this.render(outputs[0][0],this.input);
          return true;
        }
      }
      registerProcessor("atelier-paper",PaperFriction);`;
  }

  async function create(seed) {
    const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Audio || typeof AudioWorkletNode === "undefined") throw Error("No local audio worklet");
    const ctx = new Audio({ latencyHint: "interactive" });
    // Blob module imports from file: are denied in several Chromium builds.
    // Only the static source is embedded, never a recording or user text.
    const url = "data:text/javascript;charset=utf-8," + encodeURIComponent(moduleSource());
    try {
      await ctx.resume();
      await ctx.audioWorklet.addModule(url);
      const node = new AudioWorkletNode(ctx, "atelier-paper", {
        numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1], processorOptions: { seed },
      });
      node.connect(ctx.destination);
      let live = false;
      function mute() {
        live = false;
        node.port.postMessage({ gain: 0, water: 0, speed: 0 });
        if (ctx.state !== "closed") ctx.suspend().catch(() => {});
      }
      mute();
      return {
        update(m, wet) {
          if (!live) { live = true; ctx.resume().catch(() => {}); }
          node.port.postMessage(contact(m, wet));
        },
        mute,
        close() {
          node.disconnect();
          node.port.close();
          if (ctx.state !== "closed") ctx.close().catch(() => {});
        },
      };
    } catch (error) {
      ctx.close().catch(() => {});
      throw error;
    }
  }
  return { contact, friction, create };
})();
if (typeof module !== "undefined" && module.exports) module.exports = AtelierFoley;
