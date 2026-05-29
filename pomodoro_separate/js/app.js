(() => {
  'use strict';

  const DEFAULTS = {
    workMinutes: 25,
    shortMinutes: 5,
    longMinutes: 15,
    cyclesBeforeLong: 4,
    volume: 35,
    track: 'lofi'
  };

  const STORAGE_SETTINGS = 'pomodoro.settings.v1';
  const STORAGE_STATS = 'pomodoro.stats.v1';
  const CIRCLE_LENGTH = 2 * Math.PI * 104;
  const $ = (id) => document.getElementById(id);

  const ui = {
    todayCount: $('todayCount'), cycleText: $('cycleText'), stateText: $('stateText'),
    progressCircle: $('progressCircle'), timeFace: $('timeFace'), modeLabel: $('modeLabel'),
    timeText: $('timeText'), hintText: $('hintText'), startBtn: $('startBtn'), pauseBtn: $('pauseBtn'),
    skipBtn: $('skipBtn'), resetBtn: $('resetBtn'), trackSelect: $('trackSelect'),
    musicBtn: $('musicBtn'), randomBtn: $('randomBtn'), volumeRange: $('volumeRange'),
    volumeText: $('volumeText'), resetAllBtn: $('resetAllBtn'), toast: $('toast')
  };

  const controls = {
    workMinutes: { range: $('workRange'), number: $('workNumber'), min: 1, max: 180 },
    shortMinutes: { range: $('shortRange'), number: $('shortNumber'), min: 1, max: 90 },
    longMinutes: { range: $('longRange'), number: $('longNumber'), min: 1, max: 120 },
    cyclesBeforeLong: { range: $('cyclesRange'), number: $('cyclesNumber'), min: 1, max: 12 }
  };

  let settings = loadSettings();
  let stats = loadStats();
  let timer = {
    mode: 'work',
    currentCycle: 1,
    total: settings.workMinutes * 60,
    remaining: settings.workMinutes * 60,
    running: false,
    endAt: 0,
    rafId: 0
  };

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.nodes = [];
      this.timers = [];
      this.playing = false;
      this.currentTrack = settings.track;
    }

    async unlock() {
      if (!this.ctx) {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (!AudioContext) return false;
        this.ctx = new AudioContext();
        this.master = this.ctx.createGain();
        this.master.gain.value = settings.volume / 100;
        this.master.connect(this.ctx.destination);
      }
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      return true;
    }

    setVolume(value) {
      if (this.master) this.master.gain.setTargetAtTime(value / 100, this.ctx.currentTime, .025);
    }

    stop() {
      this.playing = false;
      this.timers.forEach(clearInterval);
      this.timers = [];
      this.nodes.forEach((node) => {
        try { node.stop && node.stop(); } catch (_) {}
        try { node.disconnect && node.disconnect(); } catch (_) {}
      });
      this.nodes = [];
      ui.musicBtn.textContent = 'Вкл. музыку';
      ui.musicBtn.classList.remove('primary');
    }

    async play(track = this.currentTrack) {
      const ok = await this.unlock();
      if (!ok) return toast('Web Audio API не поддерживается этим браузером');
      this.stop();
      this.currentTrack = track;
      this.playing = true;
      if (track === 'lofi') this.lofi();
      if (track === 'rain') this.rain();
      if (track === 'white') this.whiteNoise();
      if (track === 'piano') this.piano();
      ui.musicBtn.textContent = 'Выкл. музыку';
      ui.musicBtn.classList.add('primary');
    }

    noiseBuffer(seconds = 2) {
      const length = Math.floor(this.ctx.sampleRate * seconds);
      const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
      return buffer;
    }

    addNode(node) { this.nodes.push(node); return node; }
    addTimer(id) { this.timers.push(id); return id; }

    makeOsc(freq, type, gainValue, destination = this.master) {
      const osc = this.addNode(this.ctx.createOscillator());
      const gain = this.addNode(this.ctx.createGain());
      osc.type = type;
      osc.frequency.value = freq;
      gain.gain.value = gainValue;
      osc.connect(gain).connect(destination);
      osc.start();
      return { osc, gain };
    }

    whiteNoise() {
      const source = this.addNode(this.ctx.createBufferSource());
      const filter = this.addNode(this.ctx.createBiquadFilter());
      const gain = this.addNode(this.ctx.createGain());
      source.buffer = this.noiseBuffer(2.5);
      source.loop = true;
      filter.type = 'lowpass';
      filter.frequency.value = 1400;
      gain.gain.value = .28;
      source.connect(filter).connect(gain).connect(this.master);
      source.start();
    }

    rain() {
      const source = this.addNode(this.ctx.createBufferSource());
      const filter = this.addNode(this.ctx.createBiquadFilter());
      const gain = this.addNode(this.ctx.createGain());
      source.buffer = this.noiseBuffer(3);
      source.loop = true;
      filter.type = 'bandpass';
      filter.frequency.value = 900;
      filter.Q.value = .65;
      gain.gain.value = .28;
      source.connect(filter).connect(gain).connect(this.master);
      source.start();

      this.addTimer(setInterval(() => {
        if (!this.playing) return;
        const drop = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        drop.frequency.value = 620 + Math.random() * 900;
        drop.type = 'sine';
        const now = this.ctx.currentTime;
        g.gain.setValueAtTime(.0001, now);
        g.gain.exponentialRampToValueAtTime(.07, now + .015);
        g.gain.exponentialRampToValueAtTime(.0001, now + .16);
        drop.connect(g).connect(this.master);
        drop.start(now); drop.stop(now + .18);
      }, 130));
    }

    lofi() {
      const filter = this.addNode(this.ctx.createBiquadFilter());
      filter.type = 'lowpass'; filter.frequency.value = 950; filter.Q.value = .7;
      filter.connect(this.master);
      const chords = [[196, 246.94, 329.63], [174.61, 220, 293.66], [207.65, 261.63, 329.63], [164.81, 220, 277.18]];
      let step = 0;
      const playChord = () => {
        const now = this.ctx.currentTime;
        chords[step % chords.length].forEach((freq, i) => {
          const osc = this.ctx.createOscillator();
          const g = this.ctx.createGain();
          osc.type = i === 0 ? 'triangle' : 'sine';
          osc.frequency.value = freq;
          g.gain.setValueAtTime(.0001, now);
          g.gain.exponentialRampToValueAtTime(.065, now + .08);
          g.gain.exponentialRampToValueAtTime(.0001, now + 2.8);
          osc.connect(g).connect(filter);
          osc.start(now); osc.stop(now + 3);
        });
        step++;
      };
      const beat = () => {
        const now = this.ctx.currentTime;
        const kick = this.ctx.createOscillator();
        const kg = this.ctx.createGain();
        kick.type = 'sine';
        kick.frequency.setValueAtTime(120, now);
        kick.frequency.exponentialRampToValueAtTime(48, now + .18);
        kg.gain.setValueAtTime(.12, now);
        kg.gain.exponentialRampToValueAtTime(.0001, now + .22);
        kick.connect(kg).connect(this.master);
        kick.start(now); kick.stop(now + .24);
      };
      playChord(); beat();
      this.addTimer(setInterval(playChord, 2900));
      this.addTimer(setInterval(beat, 720));
    }

    piano() {
      const notes = [261.63, 329.63, 392, 523.25, 392, 329.63, 293.66, 349.23];
      let i = 0;
      const playNote = () => {
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = notes[i % notes.length];
        g.gain.setValueAtTime(.0001, now);
        g.gain.exponentialRampToValueAtTime(.16, now + .025);
        g.gain.exponentialRampToValueAtTime(.0001, now + .72);
        osc.connect(g).connect(this.master);
        osc.start(now); osc.stop(now + .78);
        i++;
      };
      playNote();
      this.addTimer(setInterval(playNote, 520));
      this.makeOsc(130.81, 'sine', .035);
    }

    async notify() {
      const ok = await this.unlock();
      if (!ok) return;
      const now = this.ctx.currentTime;
      [880, 1174.66, 1567.98].forEach((freq, i) => {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        const start = now + i * .14;
        osc.type = 'sine';
        osc.frequency.value = freq;
        g.gain.setValueAtTime(.0001, start);
        g.gain.exponentialRampToValueAtTime(.18, start + .018);
        g.gain.exponentialRampToValueAtTime(.0001, start + .12);
        osc.connect(g).connect(this.master);
        osc.start(start); osc.stop(start + .14);
      });
      if ('vibrate' in navigator) navigator.vibrate([80, 40, 80]);
    }
  }

  const sound = new SoundEngine();
  initUI();
  render();
  bindEvents();

  function loadSettings() {
    try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORAGE_SETTINGS) || '{}') }; }
    catch (_) { return { ...DEFAULTS }; }
  }

  function saveSettings() { localStorage.setItem(STORAGE_SETTINGS, JSON.stringify(settings)); }

  function localDateKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  }

  function loadStats() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_STATS) || '{}');
      return saved.date === localDateKey() ? saved : { date: localDateKey(), count: 0 };
    } catch (_) { return { date: localDateKey(), count: 0 }; }
  }

  function saveStats() { localStorage.setItem(STORAGE_STATS, JSON.stringify(stats)); }

  function checkDailyReset() {
    const today = localDateKey();
    if (stats.date !== today) {
      stats = { date: today, count: 0 };
      saveStats();
      render();
    }
  }

  function initUI() {
    Object.entries(controls).forEach(([key, pair]) => {
      pair.range.value = settings[key];
      pair.number.value = settings[key];
    });
    ui.trackSelect.value = settings.track;
    ui.volumeRange.value = settings.volume;
    ui.volumeText.textContent = `${settings.volume}%`;
    ui.progressCircle.style.strokeDasharray = CIRCLE_LENGTH;
  }

  function bindEvents() {
    ['pointerdown', 'touchstart', 'mousedown'].forEach((eventName) => {
      document.addEventListener(eventName, () => sound.unlock(), { once: true, passive: true });
    });

    document.querySelectorAll('button').forEach((btn) => {
      const down = () => btn.classList.add('is-pressed');
      const up = () => btn.classList.remove('is-pressed');
      btn.addEventListener('pointerdown', down);
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointercancel', up);
      btn.addEventListener('mouseleave', up);
    });

    ui.startBtn.addEventListener('click', startTimer);
    ui.pauseBtn.addEventListener('click', pauseTimer);
    ui.resetBtn.addEventListener('click', resetStage);
    ui.skipBtn.addEventListener('click', () => finishStage(true));
    ui.musicBtn.addEventListener('click', () => sound.playing ? sound.stop() : sound.play(settings.track));
    ui.randomBtn.addEventListener('click', randomTrack);
    ui.trackSelect.addEventListener('change', () => {
      settings.track = ui.trackSelect.value;
      saveSettings();
      if (sound.playing) sound.play(settings.track);
    });
    ui.volumeRange.addEventListener('input', () => {
      settings.volume = Number(ui.volumeRange.value);
      ui.volumeText.textContent = `${settings.volume}%`;
      sound.setVolume(settings.volume);
      saveSettings();
    });
    ui.resetAllBtn.addEventListener('click', () => {
      if (!confirm('Сбросить интервалы, музыку и статистику за сегодня?')) return;
      localStorage.removeItem(STORAGE_SETTINGS);
      localStorage.removeItem(STORAGE_STATS);
      sound.stop();
      settings = { ...DEFAULTS };
      stats = { date: localDateKey(), count: 0 };
      timer.mode = 'work';
      timer.currentCycle = 1;
      timer.running = false;
      setDuration(settings.workMinutes * 60);
      initUI(); render(); toast('Настройки сброшены');
    });

    Object.entries(controls).forEach(([key, pair]) => {
      const apply = (raw) => {
        const value = clamp(Math.round(Number(raw) || pair.min), pair.min, pair.max);
        settings[key] = value;
        pair.range.value = value;
        pair.number.value = value;
        saveSettings();
        if (key === 'cyclesBeforeLong') timer.currentCycle = clamp(timer.currentCycle, 1, settings.cyclesBeforeLong);
        if (!timer.running) setDuration(durationFor(timer.mode));
        render();
      };
      pair.range.addEventListener('input', (e) => apply(e.target.value));
      pair.number.addEventListener('input', (e) => apply(e.target.value));
    });

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && timer.running) tick();
    });
  }

  function startTimer() {
    if (timer.running) return;
    sound.unlock();
    timer.running = true;
    timer.endAt = Date.now() + timer.remaining * 1000;
    loop();
    render();
    toast('Таймер запущен');
  }

  function pauseTimer() {
    if (!timer.running) return;
    tick();
    timer.running = false;
    cancelAnimationFrame(timer.rafId);
    render();
    toast('Пауза');
  }

  function resetStage() {
    timer.running = false;
    cancelAnimationFrame(timer.rafId);
    setDuration(durationFor(timer.mode));
    render();
    toast('Этап сброшен');
  }

  function loop() {
    tick();
    if (timer.running) timer.rafId = requestAnimationFrame(loop);
  }

  function tick() {
    checkDailyReset();
    timer.remaining = Math.max(0, Math.ceil((timer.endAt - Date.now()) / 1000));
    if (timer.remaining <= 0 && timer.running) finishStage(false);
    else render();
  }

  async function finishStage(skipped) {
    const oldMode = timer.mode;
    timer.running = false;
    cancelAnimationFrame(timer.rafId);
    sound.stop();
    if (!skipped) await sound.notify();

    if (oldMode === 'work') {
      if (!skipped) {
        stats.count += 1;
        saveStats();
      }
      timer.mode = timer.currentCycle >= settings.cyclesBeforeLong ? 'long' : 'short';
    } else {
      timer.currentCycle = oldMode === 'long' ? 1 : clamp(timer.currentCycle + 1, 1, settings.cyclesBeforeLong);
      timer.mode = 'work';
    }
    setDuration(durationFor(timer.mode));
    render();
    toast(skipped ? 'Этап пропущен' : nextStageMessage(oldMode));
  }

  function nextStageMessage(oldMode) {
    if (oldMode === 'work') return timer.mode === 'long' ? 'Работа завершена. Длинный перерыв!' : 'Работа завершена. Короткий перерыв!';
    return 'Перерыв завершён. Пора работать!';
  }

  function durationFor(mode) {
    if (mode === 'work') return settings.workMinutes * 60;
    if (mode === 'short') return settings.shortMinutes * 60;
    return settings.longMinutes * 60;
  }

  function setDuration(seconds) {
    timer.total = Math.max(1, seconds);
    timer.remaining = timer.total;
    timer.endAt = Date.now() + timer.remaining * 1000;
  }

  function render() {
    const progress = 1 - (timer.remaining / timer.total);
    ui.progressCircle.style.strokeDashoffset = String(CIRCLE_LENGTH * (1 - clamp(progress, 0, 1)));
    ui.todayCount.textContent = stats.count;
    ui.cycleText.textContent = `Цикл ${timer.currentCycle} из ${settings.cyclesBeforeLong}`;
    ui.stateText.textContent = timer.running ? 'Идёт' : 'Пауза';
    ui.modeLabel.textContent = modeName(timer.mode);
    ui.timeText.textContent = formatTime(timer.remaining);
    ui.hintText.textContent = timer.running ? 'Сконцентрируйся на текущем этапе' : 'Можно стартовать, изменить настройки или включить музыку';
    ui.timeFace.classList.toggle('pulse', timer.running);
    ui.startBtn.disabled = timer.running;
    ui.pauseBtn.disabled = !timer.running;
    document.title = `${formatTime(timer.remaining)} — ${modeName(timer.mode)}`;
  }

  function modeName(mode) {
    return mode === 'work' ? 'Работа' : mode === 'short' ? 'Короткий перерыв' : 'Длинный перерыв';
  }

  function formatTime(seconds) {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function randomTrack() {
    const tracks = ['lofi', 'rain', 'white', 'piano'];
    let next = settings.track;
    while (tracks.length > 1 && next === settings.track) next = tracks[Math.floor(Math.random() * tracks.length)];
    settings.track = next;
    ui.trackSelect.value = next;
    saveSettings();
    toast(`Выбран трек: ${ui.trackSelect.options[ui.trackSelect.selectedIndex].text}`);
    if (sound.playing) sound.play(next);
  }

  function toast(message) {
    ui.toast.textContent = message;
    ui.toast.classList.add('show');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => ui.toast.classList.remove('show'), 2200);
  }

  function clamp(value, min, max) { return Math.min(max, Math.max(min, value)); }

  registerServiceWorker();

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;

    const isLocalhost = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    const isSecure = location.protocol === 'https:' || isLocalhost;

    if (!isSecure) return;

    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./service-worker.js').catch(() => {});
    });
  }
})();
