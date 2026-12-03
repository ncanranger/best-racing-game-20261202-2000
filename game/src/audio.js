// Synthesised sound: no audio files, everything is WebAudio oscillators and
// filtered noise. Engine pitch follows speed, skids hiss, boost whooshes, the
// start lights beep. Created lazily on first user gesture; M toggles mute.
export function createAudio() {
  let ctx = null;
  let engineOsc = null;
  let engineOsc2 = null;
  let engineGain = null;
  let skidSrc = null;
  let skidGain = null;
  let muted = false;

  function ensure() {
    if (ctx) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      engineGain = ctx.createGain();
      engineGain.gain.value = 0;
      engineGain.connect(ctx.destination);
      engineOsc = ctx.createOscillator();
      engineOsc.type = 'sawtooth';
      engineOsc.frequency.value = 60;
      engineOsc2 = ctx.createOscillator();
      engineOsc2.type = 'square';
      engineOsc2.frequency.value = 30;
      const g2 = ctx.createGain();
      g2.gain.value = 0.4;
      engineOsc.connect(engineGain);
      engineOsc2.connect(g2);
      g2.connect(engineGain);
      engineOsc.start();
      engineOsc2.start();
      // Skid: looped white noise through a band-pass.
      const len = ctx.sampleRate * 1;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
      skidSrc = ctx.createBufferSource();
      skidSrc.buffer = buf;
      skidSrc.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 900;
      filter.Q.value = 0.8;
      skidGain = ctx.createGain();
      skidGain.gain.value = 0;
      skidSrc.connect(filter);
      filter.connect(skidGain);
      skidGain.connect(ctx.destination);
      skidSrc.start();
      return true;
    } catch {
      return false;
    }
  }

  function beep(freq, dur, vol, when = 0) {
    if (!ensure() || muted) return;
    const t = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  return {
    unlock() { ensure(); if (ctx && ctx.state === 'suspended') ctx.resume(); },
    get muted() { return muted; },
    toggleMute() {
      muted = !muted;
      if (engineGain) engineGain.gain.value = 0;
      if (skidGain) skidGain.gain.value = 0;
      return muted;
    },
    /** Call every frame with the player's speed (px/s), drift and boost state. */
    engine(speed, lateral, boosting, racing) {
      if (!ensure() || muted) return;
      const norm = Math.min(1, Math.abs(speed) / 430);
      const target = racing ? 0.05 + norm * 0.11 : 0;
      engineGain.gain.setTargetAtTime(target, ctx.currentTime, 0.08);
      const f = 55 + norm * 165 + (boosting ? 40 : 0);
      engineOsc.frequency.setTargetAtTime(f, ctx.currentTime, 0.05);
      engineOsc2.frequency.setTargetAtTime(f * 0.5, ctx.currentTime, 0.05);
      const skid = Math.min(1, Math.abs(lateral) / 130) * (Math.abs(speed) > 120 ? 1 : 0);
      skidGain.gain.setTargetAtTime(racing ? skid * 0.12 : 0, ctx.currentTime, 0.06);
    },
    countBeep(final) { beep(final ? 880 : 440, final ? 0.5 : 0.18, 0.25); },
    lapChime() { beep(660, 0.12, 0.2); beep(990, 0.22, 0.2, 0.1); },
    finishFanfare() {
      beep(523, 0.15, 0.22); beep(659, 0.15, 0.22, 0.12);
      beep(784, 0.15, 0.22, 0.24); beep(1047, 0.4, 0.25, 0.36);
    },
    boostWhoosh() {
      if (!ensure() || muted) return;
      const t = ctx.currentTime;
      const src = ctx.createBufferSource();
      const len = ctx.sampleRate * 0.5;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      src.buffer = buf;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(400, t);
      filter.frequency.exponentialRampToValueAtTime(2400, t + 0.4);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.25, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
      src.connect(filter); filter.connect(gain); gain.connect(ctx.destination);
      src.start(t);
    },
  };
}
