import type { AssignmentStudent } from "@/lib/assignment-data";
import type { PublishedQuestion, PublishedSurvey } from "@/lib/published-survey";
import { classKey } from "@/lib/roster";

/** 문항의 과목 하나와 신청 인원 */
export type QuestionSubject = {
  id: string;
  subject: string;
  track: string;
  groupId: number;
  demand: number;
  /** 제출한 학생 전원이 고른 과목. 학급 단위로 수업하므로 처음에는 반편성에서 뺀다. */
  common: boolean;
};

/** 문항(설문) 하나의 반편성 설정 */
export type SetupQuestion = {
  groupId: number;
  /** 반편성에서 뺀 과목. 기본은 제출한 학생 전원이 고른 과목 */
  excludedSubjectIds: string[];
  blockCount: number;
  /** 반편성에 넣은 과목 id별 분반 수 */
  sectionCounts: Record<string, number>;
};

export type AssignmentSetup = {
  /** 학급 수. 문항마다 총 분반 수 = 블록 수 × 학급 수 */
  classCount: number;
  questions: SetupQuestion[];
  updatedAt?: string;
};

export const SETUP_LIMITS = {
  classCount: 30,
  blocks: 12,
  sectionsPerSubject: 30,
};

export type SetupSubject = QuestionSubject & { share: number };

/** 문항의 과목별 신청 인원. share는 제출 학생 중 고른 비율(0~1) */
export function questionSubjects(
  published: PublishedSurvey,
  students: AssignmentStudent[],
  groupId: number,
): SetupSubject[] {
  const question = published.questions.find((item) => item.groupId === groupId);
  if (!question) return [];
  return question.subjects.map((subject) => {
    const demand = students.filter((student) => student.picks[groupId]?.includes(subject.id)).length;
    return {
      ...subject,
      groupId,
      demand,
      common: students.length > 0 && demand === students.length,
      share: students.length ? demand / students.length : 0,
    };
  });
}

/** 응답한 학생 학번으로 학급 수를 센다. */
export function detectClassCount(studentNos: string[]) {
  return new Set(studentNos.map(classKey)).size;
}

/**
 * 블록 수 = 학생 한 명이 반편성 과목 중 듣는 과목 수의 최댓값.
 * 예: 12과목 택6에서 전원 이수 3과목을 빼면 3블록.
 */
export function defaultBlockCount(
  question: PublishedQuestion,
  students: AssignmentStudent[],
  excluded: Set<string>,
) {
  let max = 0;
  for (const student of students) {
    const picks = student.picks[question.groupId] ?? [];
    max = Math.max(max, picks.filter((id) => !excluded.has(id)).length);
  }
  if (max === 0) {
    const included = question.subjects.filter((subject) => !excluded.has(subject.id)).length;
    max = Math.min(included, Math.max(0, question.pickCount - excluded.size));
  }
  return Math.max(1, Math.min(SETUP_LIMITS.blocks, max));
}

/**
 * 총 분반 수(total)를 신청 인원에 비례해 나눈다 (최대 나머지 방식).
 * 신청이 있는 과목은 총 분반 수가 허락하면 최소 1반을 연다.
 */
export function allocateSections(subjects: Pick<QuestionSubject, "id" | "demand">[], total: number) {
  const counts: Record<string, number> = {};
  for (const subject of subjects) counts[subject.id] = 0;
  const demanded = subjects.filter((subject) => subject.demand > 0);
  const totalDemand = demanded.reduce((sum, subject) => sum + subject.demand, 0);
  if (total <= 0 || totalDemand === 0) return counts;

  let remaining = total;
  if (total >= demanded.length) {
    for (const subject of demanded) counts[subject.id] = 1;
    remaining -= demanded.length;
  }
  const cap = SETUP_LIMITS.sectionsPerSubject;
  // 한 반씩 늘릴 때마다 지금 반당 인원이 가장 많은 과목에 준다. 동률이면 신청이 많은 과목 먼저.
  while (remaining > 0) {
    let best: (typeof demanded)[number] | null = null;
    let bestLoad = -1;
    for (const subject of demanded) {
      const count = counts[subject.id];
      if (count >= cap) continue;
      const load = count === 0 ? Infinity : subject.demand / count;
      if (load > bestLoad || (load === bestLoad && best && subject.demand > best.demand)) {
        best = subject;
        bestLoad = load;
      }
    }
    if (!best) break;
    counts[best.id] += 1;
    remaining -= 1;
  }
  return counts;
}

export function totalSections(question: SetupQuestion) {
  return Object.values(question.sectionCounts).reduce((sum, count) => sum + count, 0);
}

export function defaultQuestionSetup(
  question: PublishedQuestion,
  students: AssignmentStudent[],
  classCount: number,
  published: PublishedSurvey,
  excludedSubjectIds?: string[],
  blockCount?: number,
): SetupQuestion {
  const subjects = questionSubjects(published, students, question.groupId);
  const excluded = excludedSubjectIds ?? subjects.filter((subject) => subject.common).map((subject) => subject.id);
  const excludedSet = new Set(excluded);
  const blocks = blockCount ?? defaultBlockCount(question, students, excludedSet);
  const included = subjects.filter((subject) => !excludedSet.has(subject.id));
  return {
    groupId: question.groupId,
    excludedSubjectIds: excluded,
    blockCount: blocks,
    sectionCounts: allocateSections(included, blocks * classCount),
  };
}

export function defaultSetup(published: PublishedSurvey, students: AssignmentStudent[], classCount: number): AssignmentSetup {
  return {
    classCount,
    questions: published.questions.map((question) => defaultQuestionSetup(question, students, classCount, published)),
  };
}

/** 저장한 설정을 지금 설문에 맞춘다. 없는 문항은 기본값으로 채운다. */
export function reconcileSetup(
  saved: AssignmentSetup | null,
  published: PublishedSurvey,
  students: AssignmentStudent[],
  detectedClassCount: number,
): AssignmentSetup {
  const classCount = saved?.classCount ?? Math.max(1, detectedClassCount);
  if (!saved) return defaultSetup(published, students, classCount);
  const byGroup = new Map(saved.questions.map((question) => [question.groupId, question]));
  return {
    classCount,
    updatedAt: saved.updatedAt,
    questions: published.questions.map((question) => {
      const kept = byGroup.get(question.groupId);
      if (!kept) return defaultQuestionSetup(question, students, classCount, published);
      const ids = new Set(question.subjects.map((subject) => subject.id));
      const excluded = kept.excludedSubjectIds.filter((id) => ids.has(id));
      const sectionCounts: Record<string, number> = {};
      for (const subject of question.subjects) {
        if (!excluded.includes(subject.id)) sectionCounts[subject.id] = kept.sectionCounts[subject.id] ?? 0;
      }
      return { groupId: question.groupId, excludedSubjectIds: excluded, blockCount: kept.blockCount, sectionCounts };
    }),
  };
}

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

function isInt(value: unknown, min: number, max: number): value is number {
  return Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
}

export function parseSetup(body: unknown, published: PublishedSurvey): Result<AssignmentSetup> {
  const record = (body ?? {}) as Record<string, unknown>;
  if (!isInt(record.classCount, 1, SETUP_LIMITS.classCount)) {
    return { ok: false, error: `학급 수는 1~${SETUP_LIMITS.classCount}개로 정해 주세요.` };
  }
  if (!Array.isArray(record.questions)) return { ok: false, error: "설정 형식이 올바르지 않습니다." };
  const byGroup = new Map<number, Record<string, unknown>>();
  for (const item of record.questions) {
    const question = (item ?? {}) as Record<string, unknown>;
    if (typeof question.groupId === "number") byGroup.set(question.groupId, question);
  }
  const questions: SetupQuestion[] = [];
  for (const question of published.questions) {
    const raw = byGroup.get(question.groupId);
    if (!raw) return { ok: false, error: "설문이 바뀌었습니다. 새로고침한 뒤 다시 저장해 주세요." };
    const ids = new Set(question.subjects.map((subject) => subject.id));
    const excluded = Array.isArray(raw.excludedSubjectIds)
      ? [...new Set(raw.excludedSubjectIds.filter((id): id is string => typeof id === "string" && ids.has(id)))]
      : [];
    if (excluded.length === ids.size) {
      return { ok: false, error: `${question.title}: 반편성할 과목을 하나 이상 남겨 주세요.` };
    }
    if (!isInt(raw.blockCount, 1, SETUP_LIMITS.blocks)) {
      return { ok: false, error: `${question.title}: 블록 수는 1~${SETUP_LIMITS.blocks}개로 정해 주세요.` };
    }
    const counts = (raw.sectionCounts ?? {}) as Record<string, unknown>;
    const sectionCounts: Record<string, number> = {};
    for (const subject of question.subjects) {
      if (excluded.includes(subject.id)) continue;
      const count = counts[subject.id] ?? 0;
      if (!isInt(count, 0, SETUP_LIMITS.sectionsPerSubject)) {
        return {
          ok: false,
          error: `${question.title} ${subject.subject}: 반 수는 0~${SETUP_LIMITS.sectionsPerSubject}개로 정해 주세요.`,
        };
      }
      sectionCounts[subject.id] = count;
    }
    questions.push({ groupId: question.groupId, excludedSubjectIds: excluded, blockCount: raw.blockCount, sectionCounts });
  }
  return { ok: true, value: { classCount: record.classCount, questions } };
}
