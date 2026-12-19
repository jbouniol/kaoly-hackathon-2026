// Resample the mono Web Audio input without resetting phase at render boundaries.
class PcmWorklet extends AudioWorkletProcessor {
  constructor() {
    super();
    this.rate = 16000;
    this.frame = new DataView(new ArrayBuffer(640)); // 20 ms of PCM16
    this.offset = 0;
    this.energy = 0;
    this.phase = 0;
    this.sum = 0;
  }

  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    for (let i = 0; i < channel.length; i++) {
      let weight = this.rate;
      while (weight > 0) {
        const portion = Math.min(sampleRate - this.phase, weight);
        this.sum += channel[i] * portion;
        this.phase += portion;
        weight -= portion;
        if (this.phase < sampleRate) break;
        const sample = Math.max(-1, Math.min(1, this.sum / sampleRate));
        this.phase = this.sum = 0;
        this.frame.setInt16(this.offset, Math.round(sample * (sample < 0 ? 32768 : 32767)), true);
        this.offset += 2;
        this.energy += sample * sample;
        if (this.offset === this.frame.byteLength) {
          const pcm = this.frame.buffer;
          const level = Math.sqrt(this.energy / (this.offset / 2));
          this.port.postMessage({ pcm, level }, [pcm]);
          this.frame = new DataView(new ArrayBuffer(640));
          this.offset = this.energy = 0;
        }
      }
    }
    return true;
  }
}

registerProcessor('pcm-input', PcmWorklet);
