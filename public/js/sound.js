let ctx;
export const sound = { on: true };
function knock(freq, at, len, vol) {
  const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + at;
  o.type = 'triangle';
  o.frequency.setValueAtTime(freq * 1.8, t); o.frequency.exponentialRampToValueAtTime(freq, t + .025);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .003); g.gain.exponentialRampToValueAtTime(.0001, t + len);
  o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + len);
}
const SOUNDS = {
  move: [[210, 0, .09, .5]], capture: [[260, 0, .06, .5], [150, .045, .11, .6]], check: [[420, 0, .1, .35], [560, .08, .14, .3]],
  castle: [[210, 0, .08, .5], [210, .1, .09, .5]], start: [[392, 0, .16, .25], [523, .12, .25, .25]],
  end: [[523, 0, .2, .25], [392, .15, .2, .25], [330, .3, .4, .25]], low: [[880, 0, .1, .2], [880, .15, .1, .2]],
};
export function play(name) {
  if (!sound.on) return;
  try { ctx ??= new AudioContext(); if (ctx.state === 'suspended') ctx.resume(); SOUNDS[name].forEach(s => knock(...s)); } catch { /* sem áudio */ }
}
export function playMove(m) { play(/[+#]/.test(m.san) ? 'check' : m.captured ? 'capture' : m.san.startsWith('O') ? 'castle' : 'move'); }
