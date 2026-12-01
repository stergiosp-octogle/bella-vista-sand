// The beach's sound (SandElement), synthesised from noise: the sea far off, the hiss of sand under a moving finger and
// a wave's wash. It starts on the visitor's first touch, as browsers ask.

const WAVE = 4.8;

function noiseBuffer(context: AudioContext, seconds: number, brown: boolean) {
  const buffer = context.createBuffer(1, Math.floor(context.sampleRate * seconds), context.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;

  for (let index = 0; index < data.length; index++) {
    const white = Math.random() * 2 - 1;

    if (brown) {
      last = (last + 0.02 * white) / 1.02;
      data[index] = last * 3.5;
    } else {
      data[index] = white;
    }
  }

  return buffer;
}

export class SandAudio {
  #context: AudioContext | null = null;
  #master: GainNode | null = null;
  #swell: GainNode | null = null;
  #hiss: GainNode | null = null;
  #crackle: GainNode | null = null;
  #white: AudioBuffer | null = null;
  #brown: AudioBuffer | null = null;
  #timer = 0;
  #on = true;

  get on() {
    return this.#on;
  }

  // The first touch or key builds the graph; later ones only wake a suspended context.
  unlock() {
    if (this.#context) {
      void this.#context.resume();

      return;
    }

    const Context = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

    if (!Context) {
      return;
    }

    const context = new Context();

    this.#context = context;
    this.#white = noiseBuffer(context, 2, false);
    this.#brown = noiseBuffer(context, 6, true);
    this.#master = new GainNode(context, { gain: this.#on ? 0.9 : 0 });
    this.#master.connect(context.destination);
    this.#sea(context);
    this.#sand(context);
  }

  toggle() {
    this.#on = !this.#on;

    if (this.#master && this.#context) {
      this.#master.gain.setTargetAtTime(this.#on ? 0.9 : 0, this.#context.currentTime, 0.15);
    }

    return this.#on;
  }

  // The finger's speed in page pixels a second: silent at rest, a soft hiss when slow, a coarse rasp when quick.
  scrape(speed: number) {
    const context = this.#context;

    if (!context || !this.#hiss || !this.#crackle) {
      return;
    }

    const amount = Math.min(speed / 1400, 1);

    this.#hiss.gain.setTargetAtTime(amount * 0.38, context.currentTime, 0.04);
    this.#crackle.gain.setTargetAtTime(amount * (Math.random() < 0.35 ? 0.22 : 0.05), context.currentTime, 0.01);
  }

  // A wave's wash, timed to the picture: the roar as it runs up the beach, then the fizz as it draws back.
  wave() {
    const context = this.#context;

    if (!context || !this.#master || !this.#brown || !this.#white) {
      return;
    }

    const now = context.currentTime;
    const roar = new AudioBufferSourceNode(context, { buffer: this.#brown });
    const tone = new BiquadFilterNode(context, { type: "lowpass", frequency: 250, Q: 0.6 });
    const roarGain = new GainNode(context, { gain: 0 });
    const fizz = new AudioBufferSourceNode(context, { buffer: this.#white, loop: true });
    const fizzTone = new BiquadFilterNode(context, { type: "highpass", frequency: 2600, Q: 0.5 });
    const fizzGain = new GainNode(context, { gain: 0 });

    tone.frequency.setValueAtTime(250, now);
    tone.frequency.linearRampToValueAtTime(1500, now + 1.2);
    tone.frequency.linearRampToValueAtTime(700, now + 2.6);
    tone.frequency.linearRampToValueAtTime(380, now + WAVE);
    roarGain.gain.setValueAtTime(0, now);
    roarGain.gain.linearRampToValueAtTime(0.6, now + 1.3);
    roarGain.gain.linearRampToValueAtTime(0.42, now + 2.1);
    roarGain.gain.linearRampToValueAtTime(0.06, now + 4.0);
    roarGain.gain.linearRampToValueAtTime(0, now + WAVE);
    fizzGain.gain.setValueAtTime(0, now);
    fizzGain.gain.linearRampToValueAtTime(0, now + 1.8);
    fizzGain.gain.linearRampToValueAtTime(0.13, now + 2.8);
    fizzGain.gain.linearRampToValueAtTime(0, now + WAVE);
    roar.connect(tone).connect(roarGain).connect(this.#master);
    fizz.connect(fizzTone).connect(fizzGain).connect(this.#master);
    roar.start(now);
    fizz.start(now);
    roar.stop(now + WAVE + 0.1);
    fizz.stop(now + WAVE + 0.1);
  }

  // A hidden tab goes quiet, and picks up again where it was.
  sleep() {
    void this.#context?.suspend();
  }

  wake() {
    void this.#context?.resume();
  }

  dispose() {
    window.clearTimeout(this.#timer);
    void this.#context?.close();
    this.#context = null;
  }

  // The sea beyond the screen: a low roll that swells every eight or so seconds and falls away, over a faint wind.
  #sea(context: AudioContext) {
    const master = this.#master as GainNode;
    const roll = new AudioBufferSourceNode(context, { buffer: this.#brown, loop: true });
    const tone = new BiquadFilterNode(context, { type: "lowpass", frequency: 520, Q: 0.4 });
    const wind = new AudioBufferSourceNode(context, { buffer: this.#white, loop: true });
    const air = new BiquadFilterNode(context, { type: "bandpass", frequency: 1100, Q: 0.35 });
    const windGain = new GainNode(context, { gain: 0.012 });

    this.#swell = new GainNode(context, { gain: 0.05 });
    roll.connect(tone).connect(this.#swell).connect(master);
    wind.connect(air).connect(windGain).connect(master);
    roll.start();
    wind.start();

    const swell = () => {
      const gain = this.#swell?.gain;
      const now = context.currentTime;

      if (!gain) {
        return;
      }

      gain.cancelScheduledValues(now);
      gain.setValueAtTime(gain.value, now);
      gain.linearRampToValueAtTime(0.16 + Math.random() * 0.06, now + 2.6);
      gain.linearRampToValueAtTime(0.04, now + 7);
      this.#timer = window.setTimeout(swell, 7000 + Math.random() * 3500);
    };

    swell();
  }

  // The sand under the finger: a soft band of noise, and a sparser high crackle for the grains.
  #sand(context: AudioContext) {
    const master = this.#master as GainNode;
    const hiss = new AudioBufferSourceNode(context, { buffer: this.#white, loop: true });
    const band = new BiquadFilterNode(context, { type: "bandpass", frequency: 2300, Q: 0.7 });
    const low = new BiquadFilterNode(context, { type: "highpass", frequency: 500, Q: 0.6 });
    const grains = new AudioBufferSourceNode(context, { buffer: this.#white, loop: true, loopStart: 0.37 });
    const sharp = new BiquadFilterNode(context, { type: "highpass", frequency: 4800, Q: 0.6 });

    this.#hiss = new GainNode(context, { gain: 0 });
    this.#crackle = new GainNode(context, { gain: 0 });
    hiss.connect(band).connect(low).connect(this.#hiss).connect(master);
    grains.connect(sharp).connect(this.#crackle).connect(master);
    hiss.start();
    grains.start();
  }
}
