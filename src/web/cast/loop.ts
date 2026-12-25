/** Draws as long as somebody watches, at most about 80 pictures a second: faster screens would only use more battery. Returns the way to stop. */
export function loop(draw: (seconds: number) => void) {
  let frame = 0, last = -Infinity;
  const next = (now: number) => { if (now - last >= 12) { last = now; draw(now / 1000); } frame = requestAnimationFrame(next); };
  next(performance.now());
  return () => cancelAnimationFrame(frame);
}
