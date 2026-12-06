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
    const known = new Map(students.map((student) => [student.studentNo, student]));
    for (const section of questionSections) {
      for (const studentNo of section.studentNos) {
        const student = known.get(studentNo);
        // 응답을 고친 뒤 예전 교과 반에 남아 있으면 안 된다.
        if (student && !studentIncludedPicks(student, value).includes(section.subjectId)) {
          problems.push(`${studentNo}: 고르지 않은 교과(${section.label}) 반에 들어 있습니다.`);
        }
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

/** 반 구조(id·문항·교과·블록·라벨)가 같은지. 미세조정은 학생 명단만 바꾼다. */
export function sameSectionStructure(current: ClassSection[], next: ClassSection[]) {
  if (current.length !== next.length) return false;
  const byId = new Map(next.map((section) => [section.id, section]));
  return current.every((section) => {
    const other = byId.get(section.id);
    return (
      !!other &&
      other.groupId === section.groupId &&
      other.subjectId === section.subjectId &&
      other.block === section.block &&
      other.label === section.label
    );
  });
}

export type MoveSource =
  | { kind: "section"; sectionId: string }
  | { kind: "unplaced"; groupId: number; subjectId: string };

function studentBlocks(sections: ClassSection[], groupId: number, studentNo: string, exceptSectionId?: string) {
  const blocks = new Set<number>();
  for (const section of sections) {
    if (section.groupId !== groupId) continue;
    if (exceptSectionId && section.id === exceptSectionId) continue;
    if (section.studentNos.includes(studentNo)) blocks.add(section.block);
  }
  return blocks;
}

function studentSubjects(sections: ClassSection[], groupId: number, studentNo: string, exceptSectionId?: string) {
  const subjects = new Set<string>();
  for (const section of sections) {
    if (section.groupId !== groupId) continue;
    if (exceptSectionId && section.id === exceptSectionId) continue;
    if (section.studentNos.includes(studentNo)) subjects.add(section.subjectId);
  }
  return subjects;
}

/** 같은 교과 반으로 옮길 수 있는 대상. 시간 겹치면 제외한다. */
export function movableTargets(
  sections: ClassSection[],
  source: MoveSource,
  studentNo: string,
): ClassSection[] {
  const fromSection = source.kind === "section" ? sections.find((section) => section.id === source.sectionId) : null;
  const groupId = source.kind === "section" ? fromSection?.groupId : source.groupId;
  const subjectId = source.kind === "section" ? fromSection?.subjectId : source.subjectId;
  if (groupId === undefined || !subjectId) return [];
  if (source.kind === "section" && (!fromSection || !fromSection.studentNos.includes(studentNo))) return [];

  const exceptId = source.kind === "section" ? source.sectionId : undefined;
  const usedBlocks = studentBlocks(sections, groupId, studentNo, exceptId);

  return sections.filter((section) => {
    if (section.groupId !== groupId || section.subjectId !== subjectId) return false;
    if (source.kind === "section" && section.id === source.sectionId) return false;
    if (section.studentNos.includes(studentNo)) return false;
    if (usedBlocks.has(section.block)) return false;
    return true;
  });
}

/**
 * 학생을 다른 반으로 옮기거나 미배정에서 배치한다.
 * 같은 교과만 허용하며, 같은 블록에 다른 교과가 있으면 막는다.
 */
export function moveStudentToSection(
  sections: ClassSection[],
  source: MoveSource,
  studentNo: string,
  toSectionId: string,
): { ok: true; sections: ClassSection[] } | { ok: false; error: string } {
  const target = sections.find((section) => section.id === toSectionId);
  if (!target) return { ok: false, error: "옮길 반을 찾지 못했습니다." };
  if (target.studentNos.includes(studentNo)) return { ok: false, error: "이미 그 반에 있습니다." };

  if (source.kind === "section") {
    const from = sections.find((section) => section.id === source.sectionId);
    if (!from) return { ok: false, error: "원래 반을 찾지 못했습니다." };
    if (!from.studentNos.includes(studentNo)) return { ok: false, error: "학생을 원래 반에서 찾지 못했습니다." };
    if (from.groupId !== target.groupId) return { ok: false, error: "다른 문항의 반으로는 옮길 수 없습니다." };
    if (from.subjectId !== target.subjectId) return { ok: false, error: "같은 교과 반으로만 옮길 수 있습니다." };
    const blocks = studentBlocks(sections, from.groupId, studentNo, from.id);
    if (blocks.has(target.block)) return { ok: false, error: "그 블록에 이미 다른 교과가 있어 옮길 수 없습니다." };
    return {
      ok: true,
      sections: sections.map((section) => {
        if (section.id === from.id) {
          return { ...section, studentNos: section.studentNos.filter((no) => no !== studentNo) };
        }
        if (section.id === target.id) {
          return { ...section, studentNos: [...section.studentNos, studentNo].sort((a, b) => a.localeCompare(b)) };
        }
        return section;
      }),
    };
  }

  if (source.groupId !== target.groupId || source.subjectId !== target.subjectId) {
    return { ok: false, error: "같은 문항·교과 반으로만 배치할 수 있습니다." };
  }
  if (studentSubjects(sections, source.groupId, studentNo).has(source.subjectId)) {
    return { ok: false, error: "이미 그 교과 반에 배정되어 있습니다." };
  }
  if (studentBlocks(sections, source.groupId, studentNo).has(target.block)) {
    return { ok: false, error: "그 블록에 이미 다른 교과가 있어 배치할 수 없습니다." };
  }
  return {
    ok: true,
    sections: sections.map((section) =>
      section.id === target.id
        ? { ...section, studentNos: [...section.studentNos, studentNo].sort((a, b) => a.localeCompare(b)) }
        : section,
    ),
  };
}

/** 반에서 빼 미배정으로 돌린다. */
export function removeStudentFromSection(
  sections: ClassSection[],
  sectionId: string,
  studentNo: string,
): { ok: true; sections: ClassSection[] } | { ok: false; error: string } {
  const from = sections.find((section) => section.id === sectionId);
  if (!from) return { ok: false, error: "반을 찾지 못했습니다." };
  if (!from.studentNos.includes(studentNo)) return { ok: false, error: "학생을 반에서 찾지 못했습니다." };
  return {
    ok: true,
    sections: sections.map((section) =>
      section.id === sectionId
        ? { ...section, studentNos: section.studentNos.filter((no) => no !== studentNo) }
        : section,
    ),
  };
}

/** 선택과목 바꾸기 후보 하나. targets가 비어 있으면 고를 수 없고 reason에 이유가 있다. */
export type PickOption = {
  subjectId: string;
  subject: string;
  /** 지금 시간표에 바로 들어갈 수 있는 반 */
  targets: ClassSection[];
  reason: string | null;
};

/**
 * 학생이 이 문항에서 고른 교과 하나(fromSubjectId)를 바꿀 때 고를 수 있는 교과.
 * 원래 교과를 빼면 비는 블록(미배정이었다면 원래 비어 있던 블록)에 반이 있는 교과만 고를 수 있어,
 * 바꿔도 미배정이 새로 생기지 않는다. 반편성에서 뺀 교과는 블록과 상관없어 이 기능에서 다루지 않는다.
 */
export function pickReplacementOptions(
  sections: ClassSection[],
  question: PublishedQuestion,
  setupQuestion: SetupQuestion,
  student: AssignmentStudent,
  fromSubjectId: string,
  blockName: (block: number) => string,
): PickOption[] {
  const excluded = new Set(setupQuestion.excludedSubjectIds);
  const picked = new Set(student.picks[question.groupId] ?? []);
  if (excluded.has(fromSubjectId)) return [];
  const questionSections = sections.filter((section) => section.groupId === question.groupId);
  const fromSection = questionSections.find(
    (section) => section.subjectId === fromSubjectId && section.studentNos.includes(student.studentNo),
  );
  const usedBlocks = studentBlocks(questionSections, question.groupId, student.studentNo, fromSection?.id);
  const freeBlocks = [...Array(setupQuestion.blockCount).keys()].filter((block) => !usedBlocks.has(block));
  const freeLabel = freeBlocks.length > 0 ? freeBlocks.map(blockName).join("·") : "";

  return question.subjects
    .filter((subject) => subject.id !== fromSubjectId && !picked.has(subject.id) && !excluded.has(subject.id))
    .map((subject): PickOption => {
      const ofSubject = questionSections.filter((section) => section.subjectId === subject.id);
      if (ofSubject.length === 0) return { subjectId: subject.id, subject: subject.subject, targets: [], reason: "개설 안 함" };
      const targets = ofSubject
        .filter((section) => !usedBlocks.has(section.block))
        .sort((left, right) => left.block - right.block || left.studentNos.length - right.studentNos.length);
      return {
        subjectId: subject.id,
        subject: subject.subject,
        targets,
        reason: targets.length > 0 ? null : freeLabel ? `${freeLabel}블록에 반 없음` : "빈 블록 없음",
      };
    })
    .sort((left, right) => Number(left.targets.length === 0) - Number(right.targets.length === 0));
}

/**
 * 학생의 선택과목 하나를 바꾸고, 원래 교과 반에서 빼서 새 교과 반(toSectionId)에 넣는다.
 * 미세조정 임시본에만 반영하며, 학생 응답은 미세조정을 저장할 때 함께 저장한다.
 */
export function applyPickChange(
  sections: ClassSection[],
  question: PublishedQuestion,
  setupQuestion: SetupQuestion,
  student: AssignmentStudent,
  fromSubjectId: string,
  toSectionId: string,
):
  | { ok: true; sections: ClassSection[]; student: AssignmentStudent }
  | { ok: false; error: string } {
  const target = sections.find((section) => section.id === toSectionId);
  if (!target || target.groupId !== question.groupId) return { ok: false, error: "옮길 반을 찾지 못했습니다." };
  const picks = student.picks[question.groupId] ?? [];
  if (!picks.includes(fromSubjectId)) return { ok: false, error: "학생이 고른 교과가 아닙니다." };
  if (setupQuestion.excludedSubjectIds.includes(fromSubjectId)) {
    return { ok: false, error: "반편성에서 뺀 교과는 여기서 바꿀 수 없습니다." };
  }
  const options = pickReplacementOptions(sections, question, setupQuestion, student, fromSubjectId, String);
  const option = options.find((item) => item.subjectId === target.subjectId);
  if (!option || !option.targets.some((section) => section.id === toSectionId)) {
    return { ok: false, error: "지금 시간표에 들어갈 수 없는 교과입니다." };
  }
  const nextSections = sections.map((section) => {
    if (section.groupId !== question.groupId) return section;
    if (section.subjectId === fromSubjectId && section.studentNos.includes(student.studentNo)) {
      return { ...section, studentNos: section.studentNos.filter((no) => no !== student.studentNo) };
    }
    if (section.id === toSectionId) {
      return { ...section, studentNos: [...section.studentNos, student.studentNo].sort((a, b) => a.localeCompare(b)) };
    }
    return section;
  });
  return {
    ok: true,
    sections: nextSections,
    student: {
      ...student,
      // 선택 순서를 지키도록 같은 자리에서 바꾼다.
      picks: { ...student.picks, [question.groupId]: picks.map((id) => (id === fromSubjectId ? target.subjectId : id)) },
    },
  };
}

/** 원래 응답과 선택과목이 다른 학생 */
export function changedStudents(original: AssignmentStudent[], next: AssignmentStudent[]) {
  const before = new Map(original.map((student) => [student.studentNo, student]));
  const same = (left: string[] = [], right: string[] = []) =>
    left.length === right.length && [...left].sort().join(",") === [...right].sort().join(",");
  return next.filter((student) => {
    const prev = before.get(student.studentNo);
    if (!prev) return false;
    const groups = new Set([...Object.keys(prev.picks), ...Object.keys(student.picks)].map(Number));
    return [...groups].some((groupId) => !same(prev.picks[groupId], student.picks[groupId]));
  });
}
