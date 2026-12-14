import { addDays } from '../shared/dates.ts';
import type { Reminder } from '../shared/reminders.ts';
import type { Policy } from '../shared/types.ts';

const esc = (s: string) => s.replace(/[\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, '\\n');
const ymd = (d: string) => d.replaceAll('-', '');

/** 마감일 하루 일정 + 3일 전·전날 알림. iPhone에서 열면 캘린더 추가 화면이 뜬다. */
export function icsFor(p: Policy, end: string): string {
  const alarm = (days: number) => ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(`${p.name} 마감 ${days}일 전`)}`, `TRIGGER:-P${days}D`, 'END:VALARM'];
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//YouthRadar//KO', 'BEGIN:VEVENT', `UID:${p.id}-${ymd(end)}@youthradar`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d{3}/g, '')}`, `DTSTART;VALUE=DATE:${ymd(end)}`, `DTEND;VALUE=DATE:${ymd(addDays(end, 1))}`,
    `SUMMARY:${esc(`마감: ${p.name}`)}`, `DESCRIPTION:${esc(`${p.benefit}\n신청: ${p.applyUrl}`)}`, ...alarm(3), ...alarm(1), 'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n');
}

/**
 * 마감·접수 시작 일정을 한 파일에 담는다. 마감은 3일 전·1일 전, 접수 시작은 1일 전·당일에 알린다.
 * 파일은 이 기기에서만 만들어지고 어디로도 보내지 않는다.
 */
export function icsForAll(items: Reminder[], now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const alarm = (text: string, trigger: string) => ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(text)}`, `TRIGGER:${trigger}`, 'END:VALARM'];
  const events = items.flatMap((r) => {
    const deadline = r.kind === 'deadline';
    return [
      'BEGIN:VEVENT', `UID:${r.policyId}-${r.kind}-${ymd(r.date)}@youthradar`, `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${ymd(r.date)}`, `DTEND;VALUE=DATE:${ymd(addDays(r.date, 1))}`,
      `SUMMARY:${esc(`${deadline ? '마감' : '접수 시작'}: ${r.name}`)}`, `DESCRIPTION:${esc(`${r.benefit}\n신청: ${r.url}`)}`,
      ...(deadline ? [...alarm(`${r.name} 마감 3일 전`, '-P3D'), ...alarm(`${r.name} 마감 1일 전`, '-P1D')] : [...alarm(`${r.name} 접수 시작 1일 전`, '-P1D'), ...alarm(`${r.name} 오늘 접수 시작`, 'PT0S')]),
      'END:VEVENT',
    ];
  });
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//YouthRadar//KO', ...events, 'END:VCALENDAR', ''].join('\r\n');
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/calendar;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function addToCalendar(p: Policy) {
  if (p.period.kind !== 'range') return;
  download(`${p.id}.ics`, icsFor(p, p.period.end));
}

export function addAllToCalendar(items: Reminder[], file = 'youthradar-reminders') {
  if (items.length) download(`${file}.ics`, icsForAll(items));
}
