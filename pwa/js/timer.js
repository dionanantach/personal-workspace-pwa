/**
 * timer.js
 * Pomodoro Focus Timer with Web Audio chime and session logging.
 */

export const TIMER_PRESETS = {
  focus: { label: 'Deep Focus', minutes: 25 },
  short_break: { label: 'Short Break', minutes: 5 },
  long_break: { label: 'Long Break', minutes: 15 }
};

export class FocusTimer {
  constructor({ onTick, onComplete }) {
    this.mode = 'focus';
    this.totalSeconds = TIMER_PRESETS.focus.minutes * 60;
    this.remainingSeconds = this.totalSeconds;
    this.running = false;
    this.taskTitle = '';
    this.intervalId = null;
    this.onTick = onTick;
    this.onComplete = onComplete;
  }

  setMode(mode) {
    if (!TIMER_PRESETS[mode]) return;
    this.pause();
    this.mode = mode;
    this.totalSeconds = TIMER_PRESETS[mode].minutes * 60;
    this.remainingSeconds = this.totalSeconds;
    this.emitTick();
  }

  setTaskTitle(title) {
    this.taskTitle = String(title || '').trim();
  }

  start() {
    if (this.running) return;
    this.running = true;
    const targetEnd = Date.now() + this.remainingSeconds * 1000;
    this.intervalId = window.setInterval(() => {
      const next = Math.max(0, Math.round((targetEnd - Date.now()) / 1000));
      this.remainingSeconds = next;
      this.emitTick();
      if (next <= 0) {
        this.finish();
      }
    }, 250);
    this.emitTick();
  }

  pause() {
    this.running = false;
    if (this.intervalId !== null) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
    this.emitTick();
  }

  reset() {
    this.pause();
    this.remainingSeconds = this.totalSeconds;
    this.emitTick();
  }

  finish() {
    this.pause();
    playChime();
    const completedMinutes = Math.round(this.totalSeconds / 60);
    const completedMode = this.mode;
    const completedTask = this.taskTitle || TIMER_PRESETS[completedMode].label;
    this.remainingSeconds = this.totalSeconds;
    this.emitTick();
    if (this.onComplete) {
      this.onComplete({
        mode: completedMode,
        minutes: completedMinutes,
        taskTitle: completedTask,
        completedAt: new Date().toISOString()
      });
    }
  }

  emitTick() {
    if (this.onTick) {
      this.onTick({
        mode: this.mode,
        running: this.running,
        remainingSeconds: this.remainingSeconds,
        totalSeconds: this.totalSeconds,
        progress: this.totalSeconds > 0 ? 1 - this.remainingSeconds / this.totalSeconds : 0
      });
    }
  }
}

export function formatClock(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const mins = String(Math.floor(s / 60)).padStart(2, '0');
  const secs = String(s % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

function playChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, ctx.currentTime + i * 0.14);
      gain.gain.setValueAtTime(0.001, ctx.currentTime + i * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + i * 0.14 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.14 + 0.5);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.14);
      osc.stop(ctx.currentTime + i * 0.14 + 0.55);
    });
  } catch {
    // Ignore audio context blocks
  }
}
