import { useCallback, useEffect, useRef, useState } from 'react';
import { BRIEFING_SECONDS, speakSeconds, totalSeconds } from '../shared/briefing.ts';

export interface Briefing {
  lines: string[];
  /** 지금 읽는 문장. 시작 전에는 -1 */
  index: number;
  playing: boolean;
  /** 이 기기에 한국어 음성이 없어 글로만 보여 주는 상태 */
  silent: boolean;
  seconds: number;
  toggle: () => void;
  jump: (i: number) => void;
  stop: () => void;
}

const synth = typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : undefined;

/** 설치된 한국어 음성 중 자연스러운 것을 고른다. */
function koreanVoice(): SpeechSynthesisVoice | undefined {
  const ko = synth?.getVoices().filter((v) => v.lang.toLowerCase().startsWith('ko')) ?? [];
  const score = (v: SpeechSynthesisVoice) => ['premium', 'natural', 'enhanced', 'siri', 'yuna', '유나', 'google', 'online'].findIndex((k) => v.name.toLowerCase().includes(k));
  return ko.sort((a, b) => (score(a) < 0 ? 99 : score(a)) - (score(b) < 0 ? 99 : score(b)))[0];
}

/**
 * 문장 단위로 읽는다. 긴 글을 한 번에 넘기면 Chrome이 15초쯤에서 끊고, iOS에서는 pause()가 불안정하기 때문이다.
 * 일시정지는 취소 후 같은 문장부터 다시 읽는 방식이다.
 */
export function useBriefing(lines: string[], rate: number): Briefing {
  const [index, setIndex] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [silent, setSilent] = useState(false);
  const run = useRef(0); // 오래된 콜백을 무시하기 위한 실행 번호
  const spent = useRef(0); // 실제로 읽은 시간(ms)
  const keep = useRef<SpeechSynthesisUtterance | null>(null); // Chrome이 읽는 도중 객체를 GC하지 않도록 잡아 둔다
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const halt = useCallback(() => {
    run.current++;
    clearTimeout(timer.current);
    synth?.cancel();
    setPlaying(false);
  }, []);

  const speak = useCallback(
    (i: number) => {
      run.current++;
      const id = run.current;
      clearTimeout(timer.current);
      synth?.cancel();
      setIndex(i);
      setPlaying(true);
      const started = Date.now();

      const next = () => {
        if (run.current !== id) return;
        spent.current += Date.now() - started;
        if (i + 1 >= lines.length) {
          run.current++;
          spent.current = 0;
          setPlaying(false);
          setIndex(-1);
          return;
        }
        // 음성이 예상보다 느려 1분을 넘길 것 같으면 남은 항목을 건너뛰고 마무리한다.
        const last = lines.length - 1;
        const late = spent.current / 1000 + speakSeconds(lines[i + 1]) / rate + speakSeconds(lines[last]) / rate > BRIEFING_SECONDS;
        speak(late ? last : i + 1);
      };
      const readSilently = () => {
        if (run.current !== id) return;
        setSilent(true);
        clearTimeout(timer.current);
        synth?.cancel();
        timer.current = setTimeout(next, (speakSeconds(lines[i]) / rate) * 1000);
      };

      const voice = koreanVoice();
      if (!synth || (synth.getVoices().length > 0 && !voice)) return readSilently();
      const u = new SpeechSynthesisUtterance(lines[i]);
      u.lang = 'ko-KR';
      u.rate = rate;
      if (voice) u.voice = voice;
      u.onstart = () => {
        if (run.current !== id) return;
        clearTimeout(timer.current);
        setSilent(false);
      };
      u.onend = next;
      u.onerror = (e) => {
        if (e.error !== 'canceled' && e.error !== 'interrupted') readSilently();
      };
      keep.current = u;
      timer.current = setTimeout(readSilently, 3000); // 3초 안에 소리가 안 나면 글로 넘긴다
      synth.speak(u);
    },
    [lines, rate],
  );

  const stop = useCallback(() => {
    halt();
    spent.current = 0;
    setIndex(-1);
  }, [halt]);

  // 대본이 바뀌면(조건 변경 등) 처음으로 돌린다.
  useEffect(() => stop, [lines, stop]);
  useEffect(() => void synth?.getVoices(), []); // 음성 목록을 미리 불러온다

  const toggle = () => {
    if (playing) return halt();
    if (index < 0) spent.current = 0;
    speak(Math.max(index, 0));
  };
  const jump = (i: number) => {
    if (i < 0 || i >= lines.length) return stop();
    spent.current = (totalSeconds(lines.slice(0, i)) / rate) * 1000;
    speak(i);
  };

  return { lines, index, playing, silent, seconds: Math.round(totalSeconds(lines) / rate), toggle, jump, stop };
}
