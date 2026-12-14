export type Category = '일자리' | '주거' | '금융' | '교육' | '복지문화';

/** 미취업 / 중소기업 재직 / 그 외 재직 / 자영업·프리랜서 / 군 복무 중 */
export type Employment = 'seeking' | 'sme' | 'corp' | 'self' | 'serving';

/** 날짜 문자열은 모두 한국 시간 기준 YYYY-MM-DD */
export type Period =
  | { kind: 'range'; start?: string; end: string; note?: string }
  | { kind: 'always'; note?: string }
  /** 아직 공고 전. around는 정렬·예측용 추정일이고 화면에는 label을 보여 준다. */
  | { kind: 'expected'; around: string; label: string };

/** 정책이 요구하는 학력. 온통청년 학력 코드와 같은 구분이다. */
export type SchoolCode = 'below_hs' | 'hs_enrolled' | 'hs_expected' | 'hs' | 'univ' | 'univ_expected' | 'univ_grad' | 'grad';
/** 내 정보에서 고르는 학력. 대학 입학 예정과 석·박사 졸업을 더 나눈다(grad는 석·박사 재학). */
export type Education = SchoolCode | 'univ_admitted' | 'grad_done';

export interface Criteria {
  /** 대상 학력(하나라도 해당하면 충족). other는 앱이 판단할 수 없는 "기타" */
  schools?: (SchoolCode | 'other')[];
  minAge?: number;
  maxAge?: number;
  /** 군 복무 기간만큼 상한 나이를 늘려 준다(최대 개월 수) */
  militaryMonths?: number;
  bornFrom?: string;
  bornTo?: string;
  /** "경기" 또는 "서울 강남구". 비어 있으면 전국 */
  regions?: string[];
  employment?: Employment[];
  student?: boolean;
  /** 본인 연소득 상한(만원) */
  maxIncome?: number;
  /** 가구 기준 중위소득 상한(%) */
  maxMedian?: number;
  noHome?: boolean;
  livingAlone?: boolean;
  married?: boolean;
  /** 데이터만으로 판단할 수 없어 사용자가 직접 확인할 조건 */
  confirm?: string[];
}

/** 공고에 적힌 신청 방법. 수집한 값만 담고, 비어 있으면 화면에서 지어내지 않는다. */
export interface ApplyGuide {
  /** 신청 방법 문장 */
  method?: string;
  /** 제출 서류 문장 */
  docs?: string;
  office?: string;
  contact?: string;
  /** 온라인 신청·안내 사이트(http/https만) */
  site?: string;
  /** 복지로의 신청 → 조사 → 결정 → 지급 단계 */
  steps?: { label: string; text: string }[];
}

export interface PolicyChange {
  date: string;
  what: string;
  from: string;
  to: string;
  url?: string;
}

/** official: 공공기관 페이지 / press: 언론 보도 / secondary: 그 밖의 2차 자료 */
export type SourceGrade = 'official' | 'press' | 'secondary';

export interface Policy {
  id: string;
  name: string;
  org: string;
  category: Category;
  summary: string;
  /** 목록에 보이는 짧은 혜택 문구 */
  benefit: string;
  period: Period;
  criteria: Criteria;
  docs: string[];
  note?: string;
  applyUrl: string;
  source: { name: string; url: string; grade: SourceGrade };
  /** 처음 공고된(수집된) 날 */
  postedAt?: string;
  checkedAt: string;
  changes?: PolicyChange[];
  /** 공고에 적힌 신청 방법(수집한 값만) */
  apply?: ApplyGuide;
  /** "왜 받아야 하나" 한 줄. 내장 정책만 사람이 쓰고, 나머지는 `whyOf`가 규칙으로 만든다 */
  why?: string;
}

/** 관심 여부를 따로 가늠하는 주제 */
export type Topic = 'housing' | 'marriage';

export type PlanType = 'job' | 'military' | 'move' | 'marriage' | 'custom';

/** 직접 만든 계획이 이뤄지면 바뀌는 것. 없는 항목은 그대로 둔다. */
export interface PlanChange {
  employment?: Employment;
  student?: boolean;
  married?: boolean;
  sido?: string;
  sigungu?: string;
  /** null은 "모름" */
  income?: number | null;
}

export interface Plan {
  id: string;
  type: PlanType;
  /** YYYY-MM-DD */
  date: string;
  jobKind?: 'sme' | 'corp';
  sido?: string;
  sigungu?: string;
  /** type이 custom일 때 사용자가 붙인 이름 */
  name?: string;
  set?: PlanChange;
}

/** null은 "모름". 모르는 값은 탈락이 아니라 조건부로 판단한다. */
export interface Profile {
  birth: string;
  sido: string;
  sigungu: string;
  employment: Employment;
  /** 대학생 여부. 학력에서 정하고(`withEducation`) 미래 계획이 덮어쓴다. null이면 모름 */
  student: boolean | null;
  /** 없거나 null이면 모름 */
  education?: Education | null;
  income: number | null;
  median: number | null;
  noHome: boolean | null;
  livingAlone: boolean | null;
  married: boolean;
  servedMonths: number;
  plans: Plan[];
  /** 사용자가 직접 정한 관심 분야. 없으면 상태(대학생 등)로 정한 기본값을 쓴다. */
  interests?: Partial<Record<Topic, boolean>>;
  /** 공모전 탭: 관심 있는 공모전 분야와 목표 직무. 이 기기에만 저장한다. */
  contestFields?: ContestField[];
  goalJob?: JobGoal;
}

/** 공모전 분야 */
export type ContestField = 'idea' | 'design' | 'tech' | 'marketing' | 'writing' | 'startup' | 'policy' | 'science' | 'art';
/** 목표 직무 */
export type JobGoal = 'planning' | 'dev' | 'data' | 'design' | 'marketing' | 'content' | 'public' | 'research' | 'startup';

/**
 * 공모전. 자격(`criteria`)과 기간(`period`)은 정책과 같은 규칙 코드로 판정한다.
 * 분야·직무 연결은 사람이 정한 태그일 뿐, 입상이 채용에 유리하다는 주장이 아니다.
 */
export interface Contest {
  id: string;
  name: string;
  org: string;
  fields: ContestField[];
  /** 같은 분야로 보는 직무. 없으면 분야에서 정한 기본 연결을 쓴다(`jobsOf`) */
  jobs?: JobGoal[];
  summary: string;
  /** 상금·혜택(공고 원문 표현) */
  prize: string;
  period: Period;
  criteria: Criteria;
  /** 공고에 적힌 참가 대상 원문 */
  target?: string;
  note?: string;
  /** 주최 공식 공고에 실린 포스터 이미지의 직접 주소. 앱에 복사해 두지 않고 원본 주소를 그대로 불러온다. */
  image?: { url: string };
  applyUrl: string;
  source: { name: string; url: string; grade: SourceGrade };
  checkedAt: string;
}

export type CheckState = 'pass' | 'fail' | 'unknown';
export interface Check {
  key: string;
  label: string;
  state: CheckState;
  detail: string;
}

export type Verdict = 'eligible' | 'conditional' | 'ineligible';
export interface Evaluation {
  verdict: Verdict;
  checks: Check[];
}

/** 사용자에게 보여 주는 최종 분류. missed는 최근 7일 안에 마감된 것, hidden은 그보다 오래된 것 */
export type Bucket = 'now' | 'maybe' | 'future' | 'none' | 'missed' | 'hidden';

export interface Timing {
  state: 'open' | 'always' | 'upcoming' | 'expected' | 'closed';
  /** 마감까지 남은 날. 마감 후에는 음수 */
  daysLeft?: number;
  daysToStart?: number;
  label: string;
}

export interface FutureHit {
  date: string;
  reason: string;
}

export interface FeedItem {
  policy: Policy;
  evaluation: Evaluation;
  timing: Timing;
  bucket: Bucket;
  future?: FutureHit;
  isNew: boolean;
  /** 내 상태로 보아 관심이 낮을 주제(예: 대학생의 주택·결혼). 오늘 화면·브리핑·알림에서 빠진다. */
  offTopic: boolean;
}
