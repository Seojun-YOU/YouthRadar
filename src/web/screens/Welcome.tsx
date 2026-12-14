import { Icon } from '../icons.tsx';
import { SAMPLE_PROFILE, useStore } from '../store.tsx';

export function Welcome({ start }: { start: () => void }) {
  const { update } = useStore();
  return (
    <main className="welcome">
      <img src="/icon.svg" alt="" />
      <h1>놓친 청년 혜택,<br />오늘부터 챙겨요</h1>
      <p>흩어진 지원정책을 모아서 나에게 맞는 것만 골라 드려요.</p>
      <ul>
        <li><span className="tile"><Icon name="check" /></span><span>신청할 수 있는 것과 조건만 확인하면 되는 것을 나눠 보여 줘요</span></li>
        <li><span className="tile"><Icon name="clock" /></span><span>마감 후 7일까지는 최근 마감으로 알려 드려요</span></li>
        <li><span className="tile"><Icon name="future" /></span><span>취업·입대·이사·결혼 계획에 따라 열리는 혜택을 미리 봐요</span></li>
        <li><span className="tile"><Icon name="play" /></span><span>1분 브리핑으로 오늘 할 일을 들어 보세요</span></li>
      </ul>
      <button type="button" className="btn" onClick={start}>내 정보 입력하기</button>
      <button type="button" className="btn soft" onClick={() => update({ profile: SAMPLE_PROFILE })}>예시로 둘러보기</button>
      <small>입력한 정보는 이 기기에만 저장돼요</small>
    </main>
  );
}
