/**
 * Tone.js 기반 효과음 모듈 (오프라인/차단 시 Web Audio API 자동 폴백)
 * - 신호등 변경 시 경쾌한 '띵동'
 * - 타이머 종료 시 4화음 차임벨
 */
window.TrafficAudio = (() => {
  let audioInitialized = false;
  let webAudioCtx = null;

  function getWebAudioCtx() {
    if (!webAudioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) webAudioCtx = new Ctx();
    }
    if (webAudioCtx && webAudioCtx.state === 'suspended') {
      webAudioCtx.resume().catch(() => {});
    }
    return webAudioCtx;
  }

  async function initAudio() {
    if (audioInitialized) return;
    try {
      if (typeof Tone !== 'undefined') {
        await Tone.start();
        audioInitialized = true;
      } else {
        getWebAudioCtx();
        audioInitialized = true;
      }
    } catch (_) {
      getWebAudioCtx();
    }
  }

  function playFallbackTone(notes) {
    const ctx = getWebAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    notes.forEach(({ freq, offset, duration, gain }) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + offset);
      g.gain.setValueAtTime(0.001, now + offset);
      g.gain.exponentialRampToValueAtTime(gain || 0.16, now + offset + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, now + offset + duration);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + duration + 0.02);
    });
  }

  async function playClickChime() {
    await initAudio();
    try {
      if (typeof Tone !== 'undefined') {
        const synth = new Tone.Synth({
          oscillator: { type: 'sine' },
          envelope: { attack: 0.01, decay: 0.4, sustain: 0, release: 0.1 }
        }).toDestination();
        synth.volume.value = -10;
        const now = Tone.now();
        synth.triggerAttackRelease('E5', '8n', now);
        synth.triggerAttackRelease('C5', '8n', now + 0.15);
        setTimeout(() => synth.dispose(), 1200);
        return;
      }
    } catch (_) {}
    playFallbackTone([
      { freq: 659.25, offset: 0, duration: 0.25, gain: 0.15 },
      { freq: 523.25, offset: 0.15, duration: 0.32, gain: 0.15 }
    ]);
  }

  async function playTimeUpChime() {
    await initAudio();
    try {
      if (typeof Tone !== 'undefined') {
        const bell = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: 'sine' },
          envelope: { attack: 0.02, decay: 1.5, sustain: 0.2, release: 4 }
        }).toDestination();
        bell.volume.value = -8;
        const now = Tone.now();
        bell.triggerAttackRelease('C5', '8n', now);
        bell.triggerAttackRelease('E5', '8n', now + 0.3);
        bell.triggerAttackRelease('G5', '8n', now + 0.6);
        bell.triggerAttackRelease('C6', '2n', now + 0.9);
        setTimeout(() => bell.dispose(), 5500);
        return;
      }
    } catch (_) {}
    playFallbackTone([
      { freq: 523.25, offset: 0, duration: 0.4, gain: 0.18 },
      { freq: 659.25, offset: 0.28, duration: 0.4, gain: 0.18 },
      { freq: 783.99, offset: 0.56, duration: 0.4, gain: 0.18 },
      { freq: 1046.5, offset: 0.84, duration: 1.2, gain: 0.22 }
    ]);
  }

  return {
    initAudio,
    playClickChime,
    playTimeUpChime
  };
})();
