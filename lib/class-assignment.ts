import type { AssignmentStudent } from "@/lib/assignment-data";
import { questionSubjects, totalSections, type AssignmentSetup, type SetupQuestion } from "@/lib/assignment-setup";
import type { PublishedQuestion, PublishedSurvey } from "@/lib/published-survey";

/** 반 인원 경고 기준 (막지는 않는다) */
export const SECTION_SIZE_WARNING = { max: 50, min: 10 };

export const CLASS_ASSIGNMENT_VERSION = 1;

export type ClassSection = {
  id: string;
  groupId: number;
  subjectId: string;
  /** 문항 안 블록 번호 (0부터) */
  block: number;
  label: string;
  studentNos: string[];
};

/**
 * closed: 반 수 0으로 개설하지 않은 교과
 * overflow: 고른 교과 수가 블록 수보다 많아 다 넣을 수 없음
 * conflict: 시간이 겹치거나 자리가 없어 넣지 못함
 */
export type UnplacedReason = "closed" | "overflow" | "conflict";

export type UnplacedPick = { groupId: number; subjectId: string; studentNo: string; reason: UnplacedReason };

export const UNPLACED_LABEL: Record<UnplacedReason, string> = {
  closed: "개설 안 함",
  overflow: "블록보다 많이 고름",
  conflict: "시간 겹침",
};

export type ClassAssignment = {
  version: number;
  /** 편성에 쓴 반편성 설정 */
  setup: AssignmentSetup;
  /** 편성에 쓴 제출 응답의 지문(SHA-256). 응답이 바뀌었는지 알아보는 데 쓴다. */
  responsesKey: string;
  sections: ClassSection[];
  unplaced: UnplacedPick[];
  solvedAt: string;
  /** 계산 시간 제한에 걸려 가장 좋은 답이 아닐 수 있을 때 */
  timeLimited: boolean;
};

/** 문항별로 블록 이름을 이어서 붙인다. 1번 문항 A~C블록, 2번 문항 D블록… */
export function blockOffsets(setup: AssignmentSetup, published: PublishedSurvey) {
  const offsets = new Map<number, number>();
  let offset = 0;
  for (const question of published.questions) {
    offsets.set(question.groupId, offset);
    offset += setup.questions.find((item) => item.groupId === question.groupId)?.blockCount ?? 0;
  }
  return offsets;
}

export function blockLabel(index: number) {
  return index < 26 ? String.fromCharCode(65 + index) : `B${index + 1}`;
}

/** 학생이 이 문항에서 반을 받아야 하는 교과 (반편성에서 뺀 교과 제외) */
export function studentIncludedPicks(student: AssignmentStudent, question: SetupQuestion) {
  const excluded = new Set(question.excludedSubjectIds);
  return (student.picks[question.groupId] ?? []).filter((id) => !excluded.has(id));
}

export type QuestionCheck = {
  groupId: number;
  title: string;
  /** 편성을 막는 문제 */
  errors: string[];
  /** 알려만 주는 문제 */
  warnings: string[];
};

/** 편성 전에 알 수 있는 문제. errors가 있으면 실행하지 않는다. */
export function precheck(
  setup: AssignmentSetup,
  published: PublishedSurvey,
  students: AssignmentStudent[],
): QuestionCheck[] {
  return published.questions.map((question) => {
    const check: QuestionCheck = { groupId: question.groupId, title: question.title, errors: [], warnings: [] };
    const value = setup.questions.find((item) => item.groupId === question.groupId);
    if (!value) {
      check.errors.push("반편성 설정이 없습니다. 반편성 설정을 다시 저장해 주세요.");
      return check;
    }
    const target = value.blockCount * setup.classCount;
    const total = totalSections(value);
    if (total !== target) {
      check.errors.push(
        `총 반 수 ${total}개가 목표 ${target}개(블록 ${value.blockCount} × 학급 ${setup.classCount})와 다릅니다. 반편성 설정에서 ${
          total > target ? `${total - target}반 줄여` : `${target - total}반 늘려`
        } 주세요.`,
      );
    }
    const subjects = questionSubjects(published, students, question.groupId);
    for (const subject of subjects) {
      if (value.excludedSubjectIds.includes(subject.id)) continue;
      const count = value.sectionCounts[subject.id] ?? 0;
      if (count === 0 && subject.demand > 0) {
        check.warnings.push(`${subject.subject}: 반이 없어 신청 ${subject.demand}명이 미배정됩니다.`);
      } else if (count > 0 && subject.demand > 0) {
        const average = subject.demand / count;
        if (average > SECTION_SIZE_WARNING.max) {
          check.warnings.push(`${subject.subject}: 반당 평균 ${average.toFixed(1)}명으로 ${SECTION_SIZE_WARNING.max}명을 넘습니다.`);
        } else if (average < SECTION_SIZE_WARNING.min) {
          check.warnings.push(`${subject.subject}: 반당 평균 ${average.toFixed(1)}명으로 ${SECTION_SIZE_WARNING.min}명보다 적습니다.`);
        }
      } else if (count > 0 && subject.demand === 0) {
        check.warnings.push(`${subject.subject}: 신청이 없는데 반이 ${count}개 있습니다.`);
      }
    }
    const overflow = students.filter((student) => {
      const open = studentIncludedPicks(student, value).filter((id) => (value.sectionCounts[id] ?? 0) > 0);
      return open.length > value.blockCount;
    }).length;
    if (overflow > 0) {
      check.warnings.push(`고른 교과가 블록 ${value.blockCount}개보다 많은 학생 ${overflow}명은 일부 교과가 미배정됩니다.`);
    }
    if (value.excludedSubjectIds.some((id) => subjects.find((subject) => subject.id === id && !subject.common))) {
      check.warnings.push("반편성에서 뺀 교과(전원 선택이 아닌 교과)는 블록에 배치하지 않습니다.");
    }
    return check;
  });
}

/** 같은 교과 반이 여러 개면 "화학 1", "화학 2"처럼 블록 순서대로 번호를 붙인다. */
export function labelSections(sections: Omit<ClassSection, "label">[], subjectName: Map<string, string>) {
  const bySubject = new Map<string, Omit<ClassSection, "label">[]>();
  for (const section of sections) {
    const key = `${section.groupId}:${section.subjectId}`;
    bySubject.set(key, [...(bySubject.get(key) ?? []), section]);
  }
  const labeled: ClassSection[] = [];
  for (const group of bySubject.values()) {
    const name = subjectName.get(group[0].subjectId) ?? group[0].subjectId;
    group
      .sort((left, right) => left.block - right.block)
      .forEach((section, index) => labeled.push({ ...section, label: group.length === 1 ? name : `${name} ${index + 1}` }));
  }
  return labeled;
}

/**
 * 편성 결과가 조건을 지키는지 검사하고 미배정 목록을 만든다.
 * problems는 결과가 잘못된 경우(저장하면 안 됨)다.
 */
export function checkClassAssignment(
  setup: AssignmentSetup,
  published: PublishedSurvey,
  students: AssignmentStudent[],
  sections: ClassSection[],
) {
  const problems: string[] = [];
  const unplaced: UnplacedPick[] = [];
  for (const question of published.questions) {
    const value = setup.questions.find((item) => item.groupId === question.groupId);
    if (!value) continue;
    const questionSections = sections.filter((section) => section.groupId === question.groupId);
    const placed = new Map<string, Set<string>>();
    const blocksUsed = new Map<string, Set<number>>();
    for (const section of questionSections) {
      for (const studentNo of section.studentNos) {
        const subjects = placed.get(studentNo) ?? new Set<string>();
        const blocks = blocksUsed.get(studentNo) ?? new Set<number>();
        if (subjects.has(section.subjectId)) problems.push(`${studentNo}: ${section.label} 교과 반이 두 개입니다.`);
        if (blocks.has(section.block)) problems.push(`${studentNo}: ${question.title} 같은 블록에 반이 두 개입니다.`);
        subjects.add(section.subjectId);
        blocks.add(section.block);
        placed.set(studentNo, subjects);
        blocksUsed.set(studentNo, blocks);
      }
    }
    for (const student of students) {
      const picks = studentIncludedPicks(student, value);
      const open = picks.filter((id) => (value.sectionCounts[id] ?? 0) > 0);
      for (const subjectId of picks) {
        if (placed.get(student.studentNo)?.has(subjectId)) continue;
        const reason: UnplacedReason =
          (value.sectionCounts[subjectId] ?? 0) === 0 ? "closed" : open.length > value.blockCount ? "overflow" : "conflict";
        unplaced.push({ groupId: question.groupId, subjectId, studentNo: student.studentNo, reason });
      }
    }
    for (let block = 0; block < value.blockCount; block += 1) {
      const count = questionSections.filter((section) => section.block === block).length;
      if (count !== setup.classCount) {
        problems.push(`${question.title}: 한 블록의 반 수가 ${count}개로 학급 수 ${setup.classCount}개와 다릅니다.`);
      }
    }
  }
  return { problems: [...new Set(problems)], unplaced };
}

export function questionTitle(published: PublishedSurvey, groupId: number) {
  return published.questions.find((question: PublishedQuestion) => question.groupId === groupId)?.title ?? "";
}
