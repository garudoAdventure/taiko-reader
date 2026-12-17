import { timeAt, tickAtTime } from '../model/timing.js';

// 自動捲動的時鐘：依經過時間換算 tick，沒有任何聲音。
export function createPlayback({
  getTimeline, onTick,
  now = () => performance.now(),
  raf = (cb) => requestAnimationFrame(cb),
  caf = (id) => cancelAnimationFrame(id),
}) {
  let playing = false, startSec = 0, startMs = 0, handle = 0;

  function step() {
    if (!playing) return;
    const tl = getTimeline();
    if (!tl || !tl.segs.length) { playing = false; return; }
    const sec = startSec + (now() - startMs) / 1000;
    if (sec >= tl.duration) { playing = false; onTick(tl.totalTicks); return; }
    onTick(tickAtTime(tl, sec));
  }
  function loop() {
    handle = 0;
    step();
    if (playing) handle = raf(loop);
  }
  return {
    play(fromTick = 0) {
      const tl = getTimeline();
      if (!tl || !tl.segs.length) return;
      if (handle) caf(handle);
      startSec = timeAt(tl, fromTick); startMs = now(); playing = true;
      handle = raf(loop);
    },
    pause() { playing = false; if (handle) { caf(handle); handle = 0; } },
    isPlaying: () => playing,
    step,
  };
}
