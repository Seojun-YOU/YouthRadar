/**
 * 홈 화면에 추가한 앱(standalone)에서 아이폰이 `100dvh`를 실제 화면보다 작게 알려 주는 경우가 있다.
 * 그러면 앱이 화면 아래까지 닿지 않아 탭 바 아래에 빈 공간이 생긴다.
 * 화면 높이(`screen`)가 보이는 높이(`innerHeight`)보다 조금(1~120px) 크면 그 높이를 앱 높이로 쓴다.
 * 많이 다르거나(데스크톱 창 등) 같으면 아무것도 하지 않는다.
 */
export function fitHeight(innerHeight: number, screenLong: number): number | undefined {
  const gap = screenLong - innerHeight;
  return gap > 8 && gap <= 120 ? screenLong : undefined;
}

/** 아이폰이 홈 바 영역을 알려 주지 않을 때 쓰는 최소 아래 여백(홈 바가 있는 기종의 값) */
export const MIN_HOME_BAR = 34;

export function fitStandalone() {
  const standalone = (navigator as { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches;
  if (!standalone) return;
  // 상태 표시줄이 불투명(black)이면 앱이 그 아래에서 시작하므로 innerHeight가 이미 맞다. 투명일 때만 보정한다.
  const translucent = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')?.getAttribute('content') === 'black-translucent';
  if (!translucent) return;
  const root = document.documentElement;
  const apply = () => {
    const portrait = innerHeight >= innerWidth;
    const h = portrait ? fitHeight(innerHeight, Math.max(screen.width, screen.height)) : undefined;
    if (h) {
      root.style.setProperty('--app-h', `${h}px`);
      root.dataset.fit = 'true';
    } else {
      root.style.removeProperty('--app-h');
      delete root.dataset.fit;
    }
  };
  apply();
  addEventListener('resize', apply);
  addEventListener('orientationchange', apply);
}

/**
 * 화면 크기 진단(홈의 앱 이름을 1.2초 길게 누르면 표시). 폰이 실제로 알려 주는 값을 읽어서,
 * 기기 사양을 추측해 값을 박아 넣지 않고 정확한 원인을 찾는 데 쓴다. 값은 화면에만 보이고 어디로도 보내지 않는다.
 */
export function diagnose(): string {
  const box = (css: string) => {
    const d = document.createElement('div');
    d.style.cssText = `position:fixed;visibility:hidden;pointer-events:none;left:0;top:0;${css}`;
    document.body.appendChild(d);
    return d;
  };
  const height = (unit: string) => { const d = box(`height:100${unit}`); const h = Math.round(d.getBoundingClientRect().height); d.remove(); return h; };
  const inset = (side: 'top' | 'bottom') => { const d = box(`padding-${side}:env(safe-area-inset-${side},0px)`); const v = getComputedStyle(d).getPropertyValue(`padding-${side}`); d.remove(); return v; };
  const app = document.querySelector('.app')?.getBoundingClientRect();
  const bar = document.querySelector('.tabbar')?.getBoundingClientRect();
  const vv = window.visualViewport;
  return [
    `창 ${innerWidth}×${innerHeight} · 화면 ${screen.width}×${screen.height}`,
    `visualViewport ${vv ? `${Math.round(vv.width)}×${Math.round(vv.height)}` : '없음'}`,
    `vh ${height('vh')} · dvh ${height('dvh')} · svh ${height('svh')} · lvh ${height('lvh')}`,
    `visualViewport 위치 ${vv ? `${Math.round(vv.offsetTop)}/${Math.round(vv.pageTop)}` : '?'} · 페이지 스크롤 ${Math.round(scrollY)} · 문서 높이 ${document.documentElement.scrollHeight}`,
    `html ${Math.round(document.documentElement.getBoundingClientRect().height)} · body ${Math.round(document.body.getBoundingClientRect().height)}`,
    `안전 영역 위 ${inset('top')} · 아래 ${inset('bottom')}`,
    `앱 높이 ${app ? Math.round(app.height) : '?'} · 탭 바 아래 끝 ${bar ? Math.round(bar.bottom) : '?'}`,
    `홈 화면 앱 ${(navigator as { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches ? '예' : '아니요'} · 높이 보정 ${document.documentElement.dataset.fit ? '적용' : '없음'}`,
  ].join('\n');
}
