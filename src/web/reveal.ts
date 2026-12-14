/** 누른 지점에서 화면 네 모서리 중 가장 먼 곳까지의 거리. 이만큼 퍼지면 화면 전체가 드러난다. */
export function revealRadius(x: number, y: number, width: number, height: number): number {
  return Math.hypot(Math.max(x, width - x), Math.max(y, height - y));
}

/**
 * 탭을 누른 지점(화면 좌표)에서 새 화면이 원형으로 퍼지며 나타나게 한다.
 * - 움직임을 줄이도록 설정한 사람(prefers-reduced-motion)에게는 아무것도 하지 않는다.
 * - 끝나면 clip-path를 남기지 않는다(스크롤·그림자가 잘리지 않게).
 */
export function revealFrom(el: HTMLElement, point: { x: number; y: number }) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || !el.animate) return;
  const box = el.getBoundingClientRect();
  const x = point.x - box.left, y = point.y - box.top;
  const r = Math.ceil(revealRadius(x, y, box.width, box.height));
  el.animate(
    [{ clipPath: `circle(0px at ${x}px ${y}px)` }, { clipPath: `circle(${r}px at ${x}px ${y}px)` }],
    { duration: 520, easing: 'cubic-bezier(0.22, 0.8, 0.24, 1)' },
  );
}
