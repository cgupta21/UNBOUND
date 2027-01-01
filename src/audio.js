const PCAudio = (() => {
  // --- Web Audio Synthesizer (Engine, Sirens, Rotor & Ambient) ---

  function createAudio({ $, getGame, getMode, getDialog, dist }) {
    let audioCtx,
      master,
      engine,
      engineGain,
      audioOn = false,
      autoStart = true,
      toggleId = 0,
      nextNote = 0,
      note = 0;
    const sirens = new Map();
    let rotor;
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) {
      $('sound').disabled = true;
      $('sound').title = $('soundText').textContent = 'Audio unavailable';
      $('sound').setAttribute('aria-label', 'Audio unavailable');
    }

    function setSoundLabel() {
      $('soundText').textContent = audioOn ? 'Audio on' : 'Audio off';
      $('sound').setAttribute('aria-label', audioOn ? 'Turn audio off' : 'Turn audio on');
      const setting = $('audioSetting');
      if (setting) {
        setting.setAttribute('aria-pressed', String(audioOn));
        setting.textContent = audioOn ? 'On' : 'Off';
      }
    }

    function toggle() {
      if (!Context) return;
      const game = getGame();
      try {
        if (!audioCtx) {
          audioCtx = new Context();
          master = audioCtx.createGain();
          master.gain.value = 0.18;
          master.connect(audioCtx.destination);
          engine = audioCtx.createOscillator();
          engine.type = 'triangle';
          engineGain = audioCtx.createGain();
          engineGain.gain.value = 0.03;
          engine.connect(engineGain).connect(master);
          engine.start();
        }
        audioOn = !audioOn;
        const id = ++toggleId;
        if (audioOn) nextNote = audioCtx.currentTime;
        setSoundLabel();
        (audioOn ? audioCtx.resume() : audioCtx.suspend()).catch(() => {
          if (id !== toggleId) return;
          audioOn = audioCtx.state === 'running';
          setSoundLabel();
          game.notify('Audio unavailable');
        });
      } catch {
        game.notify('Audio unavailable');
      }
    }

    function tick() {
      if (!audioOn || audioCtx.state !== 'running') return;
      const game = getGame(),
        mode = getMode(),
        dialog = getDialog();
      const now = audioCtx.currentTime,
        v = game.vehicle;
      const active =
        mode === 'play' && !dialog && !game.busted && game.alert
          ? [...game.patrols, ...game.marine]
          : [];
      for (const [id, voice] of sirens)
        if (!active.some(c => c.id === id)) {
          voice.gain.gain.setTargetAtTime(0.0001, now, 0.045);
          voice.osc.stop(now + 0.24);
          sirens.delete(id);
        }
      for (const cop of active) {
        const range = dist(cop, game.player),
          phase = now * (game.alert.level >= 3 ? 5.6 : 3.1) + cop.id,
          targetFreq = 735 + 247 * Math.sin(phase);
        let voice = sirens.get(cop.id);
        if (!voice) {
          const osc = audioCtx.createOscillator(),
            gain = audioCtx.createGain();
          osc.type = 'triangle';
          osc.frequency.value = targetFreq;
          gain.gain.value = 0;
          osc.connect(gain).connect(master);
          osc.onended = () => {
            osc.disconnect();
            gain.disconnect();
          };
          osc.start();
          voice = { osc, gain };
          sirens.set(cop.id, voice);
        } else {
          voice.osc.frequency.setTargetAtTime(targetFreq, now, 0.035);
        }
        voice.gain.gain.setTargetAtTime(
          (0.68 / (1 + range / 22) / Math.sqrt(active.length)) * (game.room ? 0.27 : 1),
          now,
          0.1
        );
      }
      if ((game.air || v?.heli) && mode === 'play' && !dialog && !game.busted) {
        if (!rotor) {
          const osc = audioCtx.createOscillator(),
            gain = audioCtx.createGain(),
            pulse = audioCtx.createOscillator(),
            depth = audioCtx.createGain();
          osc.type = 'sawtooth';
          osc.frequency.value = 46;
          pulse.frequency.value = 13;
          gain.gain.value = 0.025;
          depth.gain.value = 0.018;
          pulse.connect(depth).connect(gain.gain);
          osc.connect(gain).connect(master);
          osc.start();
          pulse.start();
          rotor = { osc, gain, pulse, depth };
        }
        const level =
          (0.29 / (1 + (v?.heli ? 0 : dist(game.air, game.player)) / 24)) * (game.room ? 0.22 : 1);
        rotor.gain.gain.setTargetAtTime(level, now, 0.1);
        rotor.depth.gain.setTargetAtTime(level * 0.82, now, 0.1);
      } else if (rotor) {
        const old = rotor;
        rotor = null;
        old.gain.gain.setTargetAtTime(0, now, 0.04);
        old.depth.gain.setTargetAtTime(0, now, 0.04);
        old.osc.stop(now + 0.2);
        old.pulse.stop(now + 0.2);
        old.osc.onended = () => {
          old.osc.disconnect();
          old.pulse.disconnect();
          old.gain.disconnect();
          old.depth.disconnect();
        };
      }
      const running = mode === 'play' && !dialog && !game.busted && v;
      const moving = running && Math.abs(v.speed) > 0.2;
      const waveform = v?.boat ? 'sine' : v?.bike ? 'sawtooth' : 'triangle';
      if (engine.type !== waveform) engine.type = waveform;
      engine.frequency.setTargetAtTime(
        (v?.boat ? 44 : v?.bike ? 66 : 32) + Math.abs(v?.speed || 0) * (v?.bike ? 5 : 2.8),
        now,
        0.12
      );
      engineGain.gain.setTargetAtTime(moving ? 0.23 : running ? 0.1 : 0, now, 0.3);
      if (now < nextNote) return;
      const seq = [57, 64, 69, 72, 55, 62, 67, 71, 53, 60, 65, 69, 52, 59, 64, 67],
        pitch = seq[note++ % 16];
      nextNote = now + 0.43;
      const osc = audioCtx.createOscillator(),
        gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.value = 440 * 2 ** ((pitch - 69) / 12);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.22, now + 0.045);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.48);
      osc.connect(gain).connect(master);
      osc.start(now);
      osc.stop(now + 1.5);
      osc.onended = () => {
        osc.disconnect();
        gain.disconnect();
      };
    }

    return {
      toggle,
      tick,
      setHidden(hidden) {
        // Hidden tabs can stop scheduling frames before the next audio tick.
        if (master) master.gain.value = hidden ? 0 : 0.18;
      },
      start() {
        if (!audioCtx && autoStart) toggle();
      },
      enabled: () => (audioCtx ? audioOn : autoStart),
      toggleSetting() {
        if (!audioCtx && autoStart) {
          autoStart = false;
          setSoundLabel();
        } else toggle();
      },
    };
  }

  return { createAudio };
})();
