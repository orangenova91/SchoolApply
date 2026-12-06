import { randomUUID } from "node:crypto";
import highsLoader from "highs";
import type { AssignmentStudent } from "@/lib/assignment-data";
import { questionSubjects, type AssignmentSetup, type SetupQuestion } from "@/lib/assignment-setup";
import {
  checkClassAssignment,
  labelSections,
  studentIncludedPicks,
  type ClassSection,
} from "@/lib/class-assignment";
import type { PublishedQuestion, PublishedSurvey } from "@/lib/published-survey";

/**
 * 편성 계산에 쓸 전체 시간(초). API의 maxDuration(120초) 안에서 저장할 여유를 남긴다.
 * 1단계(미배정 최소화)가 시간 제한에 걸리면 더 좋은 답이 있어도 놓치고,
 * 계산이 결정적이라 다시 편성해도 같은 결과가 나오므로 가능한 한 길게 준다.
 */
const TOTAL_SECONDS = 100;
const PLACEMENT_SHARE = 0.8;
const MIN_PLACEMENT_SECONDS = 10;
const MIN_BALANCE_SECONDS = 3;

let highsPromise: ReturnType<typeof highsLoader> | undefined;

function loadHighs() {
  highsPromise ??= highsLoader().catch((error) => {
    highsPromise = undefined;
    throw error;
  });
  return highsPromise;
}

type Term = [number, string];

/** CPLEX LP 형식의 식. 줄이 너무 길지 않게 몇 항씩 끊는다. */
function linear(terms: Term[]) {
  const parts = terms.map(([coefficient, name], index) => {
    const sign = coefficient < 0 ? "-" : index === 0 ? "" : "+";
    const value = Math.abs(coefficient);
    return `${sign} ${value === 1 ? "" : `${Number(value.toFixed(6))} `}${name}`.trim();
  });
  const lines: string[] = [];
  for (let index = 0; index < parts.length; index += 12) lines.push(parts.slice(index, index + 12).join(" "));
  return lines.join("\n  ");
}

/**
 * 조합 하나의 [교과 × 블록] 인원표를 학생별 시간표로 나눈다. 행·열 합이 인원 이하면
 * 항상 나눌 수 있으므로(쾨니그 정리), 합이 남은 인원과 같은 행·열을 반드시 덮는 짝을 한 명씩 고른다.
 */
function splitCombo(matrix: number[][], size: number): (number | null)[][] {
  const remaining = matrix.map((row) => [...row]);
  const blockCount = matrix[0]?.length ?? 0;
  const patterns: (number | null)[][] = [];
  for (let left = size; left > 0; left -= 1) {
    const rowSums = remaining.map((row) => row.reduce((sum, value) => sum + value, 0));
    const colSums = Array.from({ length: blockCount }, (_, b) => remaining.reduce((sum, row) => sum + row[b], 0));
    const pattern: (number | null)[] = remaining.map(() => null);
    const used = new Set<number>();
    const search = (row: number): boolean => {
      if (row === remaining.length) return colSums.every((sum, b) => sum < left || used.has(b));
      for (let b = 0; b < blockCount; b += 1) {
        if (remaining[row][b] === 0 || used.has(b)) continue;
        pattern[row] = b;
        used.add(b);
        if (search(row + 1)) return true;
        used.delete(b);
      }
      pattern[row] = null;
      return rowSums[row] < left && search(row + 1);
    };
    if (!search(0)) throw new Error("교과 조합을 학생별로 나누지 못했습니다.");
    pattern.forEach((b, row) => {
      if (b !== null) remaining[row][b] -= 1;
    });
    patterns.push([...pattern]);
  }
  return patterns;
}

type QuestionResult = { sections: Omit<ClassSection, "label">[]; timeLimited: boolean };

/**
 * 문항 하나를 편성한다.
 * - 블록마다 반 수 = 학급 수
 * - 교과마다 블록별 반 수는 (반 수 ÷ 블록 수)의 내림~올림으로 고르게 나눈다
 * - 학생 한 명은 한 블록에 한 반만
 * 먼저 미배정을 가장 적게 만들고, 그 수를 지킨 채로 반 인원을 고르게 맞춘다.
 */
async function solveQuestion(
  question: PublishedQuestion,
  value: SetupQuestion,
  classCount: number,
  published: PublishedSurvey,
  students: AssignmentStudent[],
  seconds: number,
): Promise<QuestionResult> {
  const subjects = questionSubjects(published, students, question.groupId).filter(
    (subject) => !value.excludedSubjectIds.includes(subject.id) && (value.sectionCounts[subject.id] ?? 0) > 0,
  );
  if (subjects.length === 0) return { sections: [], timeLimited: false };
  const subjectIndex = new Map(subjects.map((subject, index) => [subject.id, index]));
  const sectionCount = subjects.map((subject) => value.sectionCounts[subject.id]);
  const blockCount = value.blockCount;
  const blocks = [...Array(blockCount).keys()];
  const low = sectionCount.map((count) => Math.floor(count / blockCount));
  const high = sectionCount.map((count) => Math.ceil(count / blockCount));

  // 같은 교과 조합을 고른 학생은 서로 바꿔도 같으므로 조합별 인원만 변수로 둔다.
  const comboMap = new Map<string, { picks: number[]; studentNos: string[] }>();
  for (const student of students) {
    const picks = studentIncludedPicks(student, value)
      .filter((id) => subjectIndex.has(id))
      .map((id) => subjectIndex.get(id)!)
      .sort((a, b) => a - b);
    if (picks.length === 0) continue;
    const key = picks.join(",");
    const combo = comboMap.get(key) ?? { picks, studentNos: [] };
    combo.studentNos.push(student.studentNo);
    comboMap.set(key, combo);
  }
  const combos = [...comboMap.values()];

  const y = (c: number, s: number, b: number) => `y${c}_${s}_${b}`;
  const u = (c: number, s: number) => `u${c}_${s}`;
  const n = (s: number, b: number) => `n${s}_${b}`;
  const d = (s: number, b: number) => `d${s}_${b}`;

  const unplacedTerms: Term[] = [];
  const balanceTerms: Term[] = [];
  const constraints: string[] = [];
  const bounds: string[] = [];
  const generals: string[] = [];
  const loads = subjects.map(() => blocks.map(() => [] as Term[]));

  combos.forEach(({ picks, studentNos }, c) => {
    const size = studentNos.length;
    for (const s of picks) {
      constraints.push(`${linear([...blocks.map((b): Term => [1, y(c, s, b)]), [1, u(c, s)]])} = ${size}`);
      unplacedTerms.push([1, u(c, s)]);
      generals.push(u(c, s));
      bounds.push(`0 <= ${u(c, s)} <= ${size}`);
      for (const b of blocks) {
        generals.push(y(c, s, b));
        bounds.push(`0 <= ${y(c, s, b)} <= ${size}`);
        loads[s][b].push([1, y(c, s, b)]);
      }
    }
    // 한 블록에서 이 조합 학생이 듣는 수업 수가 조합 인원을 넘지 않으면 학생별로 겹치지 않게 나눌 수 있다.
    if (picks.length > 1) {
      for (const b of blocks) constraints.push(`${linear(picks.map((s): Term => [1, y(c, s, b)]))} <= ${size}`);
    }
  });

  subjects.forEach((subject, s) => {
    const demand = Math.max(1, subject.demand);
    const avgLow = Math.floor(subject.demand / sectionCount[s]);
    const avgHigh = Math.ceil(subject.demand / sectionCount[s]);
    constraints.push(`${linear(blocks.map((b): Term => [1, n(s, b)]))} = ${sectionCount[s]}`);
    for (const b of blocks) {
      const load = loads[s][b];
      bounds.push(`${low[s]} <= ${n(s, b)} <= ${high[s]}`);
      generals.push(n(s, b));
      if (load.length === 0) continue;
      // 반이 없는 블록에는 학생을 넣을 수 없다.
      constraints.push(`${linear([...load, [-demand, n(s, b)]])} <= 0`);
      // 반 인원이 평균의 내림~올림 안이면 손해 0
      constraints.push(`${linear([...load, [-avgHigh, n(s, b)], [-1, d(s, b)]])} <= 0`);
      constraints.push(`${linear([...load, [-avgLow, n(s, b)], [1, d(s, b)]])} >= 0`);
      balanceTerms.push([1, d(s, b)]);
    }
  });

  for (const b of blocks) {
    constraints.push(`${linear(subjects.map((_, s): Term => [1, n(s, b)]))} = ${classCount}`);
  }

  // 블록은 이름만 다를 뿐 서로 바꿔도 같은 답이라, 블록마다 개수가 다른 교과 하나를 A블록에서 많은 쪽으로 고정한다.
  const anchor = subjects.findIndex((_, s) => low[s] !== high[s]);
  if (anchor !== -1) constraints.push(`${n(anchor, 0)} = ${high[anchor]}`);

  if (unplacedTerms.length === 0) unplacedTerms.push([0, n(0, 0)]);
  if (balanceTerms.length === 0) balanceTerms.push([0, n(0, 0)]);

  const highs = await loadHighs();
  const run = (objective: Term[], extra: string[], seconds: number, gap: number) => {
    const lp = [
      "Minimize",
      ` obj: ${linear(objective)}`,
      "Subject To",
      ...[...constraints, ...extra].map((line, index) => ` c${index}: ${line}`),
      "Bounds",
      ...bounds.map((line) => ` ${line}`),
      "General",
      ...Array.from({ length: Math.ceil(generals.length / 20) }, (_, index) =>
        ` ${generals.slice(index * 20, index * 20 + 20).join(" ")}`,
      ),
      "End",
    ].join("\n");
    const solution = highs.solve(lp, { time_limit: seconds, mip_rel_gap: gap, output_flag: false });
    const objectiveValue = (solution as { ObjectiveValue?: number }).ObjectiveValue;
    // 시간 제한에 걸리면 해를 못 찾았어도 값이 채워져 오므로 목적값이 유한한지까지 본다.
    const found =
      (solution.Status === "Optimal" || solution.Status === "Time limit reached") &&
      typeof objectiveValue === "number" &&
      Number.isFinite(objectiveValue) &&
      Object.values(solution.Columns).some((column) => "Primal" in column);
    if (!found) return null;
    const read = (name: string) => (solution.Columns[name] as { Primal?: number } | undefined)?.Primal ?? 0;
    return { read, optimal: solution.Status === "Optimal" };
  };

  // 1단계: 반을 어느 블록에 둘지 정하면서 미배정을 가장 적게 만든다.
  // 미배정 수는 정수라 상대 간격을 두면 미배정이 많을 때 몇 건 덜 줄인 답에서 멈출 수 있으므로 끝까지 찾는다.
  const startedAt = Date.now();
  const first = run(unplacedTerms, [], Math.max(MIN_PLACEMENT_SECONDS, seconds * PLACEMENT_SHARE), 0);
  if (!first) {
    throw new Error(`${question.title}: 시간 안에 편성을 찾지 못했습니다. 반 수나 블록 수를 조정해 보세요.`);
  }
  // 2단계: 1단계의 블록 배치와 미배정 수를 고정하고 반 인원만 고르게 맞춘다.
  // 배치를 고정하면 문제가 훨씬 작아지고, 1단계 답이 항상 조건을 만족하므로 실패해도 1단계 답을 쓴다.
  const unplacedNames = unplacedTerms.filter(([coefficient]) => coefficient !== 0);
  const unplacedCount = Math.round(unplacedNames.reduce((sum, [, name]) => sum + first.read(name), 0));
  const fixed = subjects.flatMap((_, s) => blocks.map((b) => `${n(s, b)} = ${Math.round(first.read(n(s, b)))}`));
  if (unplacedNames.length > 0) {
    fixed.push(`${linear(unplacedNames.map(([, name]): Term => [1, name]))} <= ${unplacedCount}`);
  }
  const balanceSeconds = Math.max(MIN_BALANCE_SECONDS, seconds - (Date.now() - startedAt) / 1000);
  const second = run(balanceTerms, fixed, balanceSeconds, 0.01);
  const read = (second ?? first).read;
  const timeLimited = !first.optimal || !second?.optimal;

  const members = subjects.map(() => blocks.map(() => [] as string[]));
  combos.forEach(({ picks, studentNos }, c) => {
    const matrix = picks.map((s) => blocks.map((b) => Math.round(read(y(c, s, b)))));
    const patterns = splitCombo(matrix, studentNos.length);
    [...studentNos].sort().forEach((studentNo, k) => {
      patterns[k].forEach((b, row) => {
        if (b !== null) members[picks[row]][b].push(studentNo);
      });
    });
  });

  const sections: Omit<ClassSection, "label">[] = [];
  subjects.forEach((subject, s) => {
    for (const b of blocks) {
      const count = Math.round(read(n(s, b)));
      if (count === 0) continue;
      const sorted = members[s][b].sort();
      // 같은 블록에 같은 교과 반이 여럿이면 학번 순으로 잘라 나눈다 (같은 학급 학생이 같은 반에 모인다).
      for (let k = 0; k < count; k += 1) {
        const start = Math.round((sorted.length * k) / count);
        const end = Math.round((sorted.length * (k + 1)) / count);
        sections.push({ id: randomUUID(), groupId: question.groupId, subjectId: subject.id, block: b, studentNos: sorted.slice(start, end) });
      }
    }
  });
  return { sections, timeLimited };
}

export async function solveClassAssignment(
  setup: AssignmentSetup,
  published: PublishedSurvey,
  students: AssignmentStudent[],
) {
  const results: QuestionResult[] = [];
  const deadline = Date.now() + TOTAL_SECONDS * 1000;
  const targets = published.questions.flatMap((question) => {
    const value = setup.questions.find((item) => item.groupId === question.groupId);
    return value ? [{ question, value }] : [];
  });
  for (const [index, { question, value }] of targets.entries()) {
    // 남은 시간을 남은 문항 수로 나눈다. 앞 문항이 일찍 끝나면 뒤 문항이 그만큼 더 쓴다.
    const seconds = Math.max(0, deadline - Date.now()) / 1000 / (targets.length - index);
    results.push(await solveQuestion(question, value, setup.classCount, published, students, seconds));
  }
  const subjectName = new Map(
    published.questions.flatMap((question) => question.subjects.map((subject) => [subject.id, subject.subject])),
  );
  const sections = labelSections(
    results.flatMap((result) => result.sections),
    subjectName,
  );
  const { problems, unplaced } = checkClassAssignment(setup, published, students, sections);
  if (problems.length > 0) throw new Error(`편성 결과를 확인하지 못했습니다: ${problems[0]}`);
  return { sections, unplaced, timeLimited: results.some((result) => result.timeLimited) };
}
