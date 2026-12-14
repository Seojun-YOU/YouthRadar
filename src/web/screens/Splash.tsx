import { useEffect, useState } from 'react';

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 앱을 열 때 잠깐 보이는 대표 화면. 탭하면 바로 넘어간다. */
export function Splash() {
  const [phase, setPhase] = useState<'show' | 'out' | 'gone'>('show');
  useEffect(() => {
    const quick = reduced();
    const a = setTimeout(() => setPhase('out'), quick ? 500 : 2000);
    const b = setTimeout(() => setPhase('gone'), quick ? 600 : 2500);
    return () => {
      clearTimeout(a);
      clearTimeout(b);
    };
  }, []);
  if (phase === 'gone') return null;
  return (
    <div className="splash" data-out={phase === 'out'} aria-hidden="true" onClick={() => setPhase('out')}>
      <svg className="splash-logo" viewBox="0 0 180 180" width="132" height="132">
        <g fill="none" stroke="#fff" strokeWidth="7" strokeLinecap="round">
          <path className="arc a1" d="M22 132a68 68 0 0 1 136 0" />
          <path className="arc a2" d="M48 132a42 42 0 0 1 84 0" />
        </g>
        <circle className="dot d0" cx="90" cy="132" r="17" fill="#fff" />
        <circle className="dot d1" cx="122" cy="72" r="12" fill="#fff" />
      </svg>
      <p className="splash-name">YouthRadar</p>
      <p className="splash-tag">놓친 청년 혜택, 오늘부터 챙겨요</p>
    </div>
  );
}
