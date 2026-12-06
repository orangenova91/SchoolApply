"use client";

import { useMemo, useState } from "react";
import type { AssignmentStudent } from "@/lib/assignment-data";
import {
  UNPLACED_LABEL,
  blockLabel,
  blockOffsets,
  pickReplacementOptions,
  studentIncludedPicks,
  type ClassAssignment,
  type UnplacedPick,
} from "@/lib/class-assignment";
import type { PublishedSurvey } from "@/lib/published-survey";

const SECONDARY_BUTTON =
  "rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50";

export type ChangePick = (studentNo: string, groupId: number, fromSubjectId: string, toSectionId: string) => string | null;

function StudentPicksModal({
  student,
  original,
  published,
  assignment,
  onChangePick,
  onClose,
}: {
  student: AssignmentStudent;
  /** 저장된 원래 응답. 바뀐 교과를 표시하는 데 쓴다. */
  original: AssignmentStudent | null;
  published: PublishedSurvey;
  assignment: ClassAssignment;
  /** 있으면 선택과목을 바꿀 수 있다 (미세조정 중일 때). */
  onChangePick?: ChangePick;
  onClose: () => void;
}) {
  /** 지금 바꾸는 중인 교과: `${groupId}:${subjectId}` */
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const subjectName = useMemo(
    () => new Map(published.questions.flatMap((question) => question.subjects.map((subject) => [subject.id, subject.subject]))),
    [published],
  );
  const offsets = useMemo(() => blockOffsets(assignment.setup, published), [assignment.setup, published]);
  const placement = useMemo(() => {
    const map = new Map<string, { label: string; sectionLabel: string }>();
    for (const section of assignment.sections) {
      if (!section.studentNos.includes(student.studentNo)) continue;
      const offset = offsets.get(section.groupId) ?? 0;
      map.set(`${section.groupId}:${section.subjectId}`, {
        label: blockLabel(offset + section.block),
        sectionLabel: section.label,
      });
    }
    return map;
  }, [assignment.sections, offsets, student.studentNo]);
  const unplaced = useMemo(() => {
    const map = new Map<string, UnplacedPick["reason"]>();
    for (const pick of assignment.unplaced) {
      if (pick.studentNo !== student.studentNo) continue;
      map.set(`${pick.groupId}:${pick.subjectId}`, pick.reason);
    }
    return map;
  }, [assignment.unplaced, student.studentNo]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="student-picks-title"
      onClick={(event) => {
        event.stopPropagation();
        onClose();
      }}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4"
    >
      <div
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-zinc-100 px-5 py-4">
          <div>
            <h2 id="student-picks-title" className="text-base font-semibold text-zinc-900">
              선택과목
            </h2>
            <p className="mt-1 text-sm text-zinc-600">
              <span className="tabular-nums">{student.studentNo}</span> {student.name}
            </p>
            {onChangePick ? (
              <p className="mt-1 text-xs text-zinc-500">
                「바꾸기」로 지금 시간표에 들어갈 수 있는 교과로만 바꿀 수 있습니다. 미세조정을 저장하면 학생 응답에도
                반영됩니다.
              </p>
            ) : null}
            {error ? <p className="mt-1 text-xs font-medium text-red-600">{error}</p> : null}
          </div>
          <button type="button" onClick={onClose} className={SECONDARY_BUTTON}>
            닫기
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {published.questions.map((question) => {
            const setup = assignment.setup.questions.find((item) => item.groupId === question.groupId);
            const picks = setup ? studentIncludedPicks(student, setup) : (student.picks[question.groupId] ?? []);
            const raw = student.picks[question.groupId] ?? [];
            const excluded = setup
              ? raw.filter((id) => setup.excludedSubjectIds.includes(id))
              : [];
            return (
              <section key={question.groupId}>
                <h3 className="text-sm font-semibold text-zinc-900">{question.title}</h3>
                {picks.length === 0 && excluded.length === 0 ? (
                  <p className="mt-1.5 text-sm text-zinc-500">선택한 교과가 없습니다.</p>
                ) : (
                  <ul className="mt-1.5 divide-y divide-zinc-100 rounded-lg border border-zinc-200">
                    {picks.map((subjectId) => {
                      const key = `${question.groupId}:${subjectId}`;
                      const placed = placement.get(key);
                      const reason = unplaced.get(key);
                      const changed = original ? !(original.picks[question.groupId] ?? []).includes(subjectId) : false;
                      const editing = editingKey === key;
                      const options =
                        editing && setup
                          ? pickReplacementOptions(
                              assignment.sections,
                              question,
                              setup,
                              student,
                              subjectId,
                              (block) => blockLabel((offsets.get(question.groupId) ?? 0) + block),
                            )
                          : [];
                      return (
                        <li key={subjectId} className="px-3 py-2 text-sm">
                          <div className="flex items-center justify-between gap-3">
                            <span className="min-w-0 truncate font-medium text-zinc-800">
                              {subjectName.get(subjectId) ?? subjectId}
                              {changed ? (
                                <span className="ml-1.5 rounded bg-sky-50 px-1.5 py-0.5 text-[11px] font-medium text-sky-700">
                                  바뀜
                                </span>
                              ) : null}
                            </span>
                            <span className="flex shrink-0 items-center gap-2">
                              {placed ? (
                                <span className="text-xs font-semibold text-violet-700" title={placed.sectionLabel}>
                                  {placed.label}블록 · {placed.sectionLabel}
                                </span>
                              ) : reason ? (
                                <span className="text-xs font-medium text-amber-700">{UNPLACED_LABEL[reason]}</span>
                              ) : (
                                <span className="text-xs text-zinc-400">—</span>
                              )}
                              {onChangePick && setup ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingKey(editing ? null : key);
                                    setError("");
                                  }}
                                  className="rounded-md border border-zinc-300 px-2 py-0.5 text-xs font-medium text-zinc-600 hover:bg-zinc-50"
                                >
                                  {editing ? "취소" : "바꾸기"}
                                </button>
                              ) : null}
                            </span>
                          </div>
                          {editing ? (
                            <select
                              autoFocus
                              defaultValue=""
                              aria-label={`${subjectName.get(subjectId) ?? subjectId} 대신 들을 교과`}
                              onChange={(event) => {
                                const toSectionId = event.target.value;
                                if (!toSectionId || !onChangePick) return;
                                const failure = onChangePick(student.studentNo, question.groupId, subjectId, toSectionId);
                                if (failure) {
                                  setError(failure);
                                  return;
                                }
                                setEditingKey(null);
                                setError("");
                              }}
                              className="mt-2 w-full rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-sm text-zinc-800 focus:border-violet-500 focus:outline-none"
                            >
                              <option value="" disabled>
                                {options.some((option) => option.targets.length > 0)
                                  ? "바꿀 교과를 고르세요"
                                  : "지금 시간표에 들어갈 수 있는 교과가 없습니다"}
                              </option>
                              {options.flatMap((option) =>
                                option.targets.length > 0
                                  ? option.targets.map((section) => (
                                      <option key={section.id} value={section.id}>
                                        {option.subject} — {blockLabel((offsets.get(question.groupId) ?? 0) + section.block)}블록 ·{" "}
                                        {section.label} ({section.studentNos.length}명)
                                      </option>
                                    ))
                                  : [
                                      <option key={option.subjectId} value={`disabled:${option.subjectId}`} disabled>
                                        {option.subject} — {option.reason}
                                      </option>,
                                    ],
                              )}
                            </select>
                          ) : null}
                        </li>
                      );
                    })}
                    {excluded.map((subjectId) => (
                      <li key={subjectId} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                        <span className="min-w-0 truncate text-zinc-600">{subjectName.get(subjectId) ?? subjectId}</span>
                        <span className="shrink-0 text-xs text-zinc-400">반편성 제외</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}

type MatrixColumn = {
  key: string;
  groupId: number;
  subjectId: string;
  subject: string;
  questionTitle: string;
};

type Cell =
  | { kind: "empty" }
  | { kind: "placed"; block: number; label: string; sectionLabel: string }
  | { kind: "unplaced"; reason: UnplacedPick["reason"] };

/**
 * 미세조정의 「학생별」 보기: 학생(세로) × 교과(가로)에 배정 블록을 보여 준다.
 * 이름을 누르면 선택과목 모달이 뜨고, onChangePick이 있으면 거기서 교과를 바꿀 수 있다.
 */
export function ClassAssignmentMatrixView({
  published,
  students,
  originalStudents,
  assignment,
  onChangePick,
  selectedStudentNo: controlledStudentNo,
  onSelectStudent,
}: {
  published: PublishedSurvey;
  students: AssignmentStudent[];
  /** 저장된 원래 응답. 주면 선택과목 모달에서 바뀐 교과를 표시한다. */
  originalStudents?: AssignmentStudent[];
  assignment: ClassAssignment;
  /** 주면 선택과목 모달에서 교과를 바꿀 수 있다. */
  onChangePick?: ChangePick;
  /** 주면 선택과목 모달을 바깥(미배정 띠 등)에서 열고 닫는다. */
  selectedStudentNo?: string | null;
  onSelectStudent?: (studentNo: string | null) => void;
}) {
  const [localStudentNo, setLocalStudentNo] = useState<string | null>(null);
  const selectedStudentNo = controlledStudentNo !== undefined ? controlledStudentNo : localStudentNo;
  const setSelectedStudentNo = onSelectStudent ?? setLocalStudentNo;
  /** 처음에는 전체 학생을 보여 주고, 체크하면 미배정 학생만 보여 준다. */
  const [unplacedOnly, setUnplacedOnly] = useState(false);
  const selectedStudent = selectedStudentNo
    ? (students.find((student) => student.studentNo === selectedStudentNo) ?? null)
    : null;
  const offsets = useMemo(() => blockOffsets(assignment.setup, published), [assignment.setup, published]);

  const columns = useMemo((): MatrixColumn[] => {
    const cols: MatrixColumn[] = [];
    for (const question of published.questions) {
      const setup = assignment.setup.questions.find((item) => item.groupId === question.groupId);
      for (const subject of question.subjects) {
        if (setup?.excludedSubjectIds.includes(subject.id)) continue;
        cols.push({
          key: `${question.groupId}:${subject.id}`,
          groupId: question.groupId,
          subjectId: subject.id,
          subject: subject.subject,
          questionTitle: question.title,
        });
      }
    }
    return cols;
  }, [assignment.setup, published]);

  /** 같은 문항의 연속한 교과를 묶은 상단 헤더 */
  const groups = useMemo(() => {
    const list: { groupId: number; title: string; span: number }[] = [];
    for (const column of columns) {
      const last = list[list.length - 1];
      if (last && last.groupId === column.groupId) last.span += 1;
      else list.push({ groupId: column.groupId, title: column.questionTitle, span: 1 });
    }
    return list;
  }, [columns]);

  /** 문항이 바뀌는 열(첫 문항 제외)에 세로 구분선을 긋는다. */
  const groupStart = (index: number) =>
    index > 0 && columns[index].groupId !== columns[index - 1].groupId ? "border-l border-l-zinc-300" : "";

  const placement = useMemo(() => {
    const map = new Map<string, { block: number; sectionLabel: string }>();
    for (const section of assignment.sections) {
      const offset = offsets.get(section.groupId) ?? 0;
      for (const studentNo of section.studentNos) {
        map.set(`${studentNo}:${section.groupId}:${section.subjectId}`, {
          block: offset + section.block,
          sectionLabel: section.label,
        });
      }
    }
    return map;
  }, [assignment.sections, offsets]);

  const unplacedMap = useMemo(() => {
    const map = new Map<string, UnplacedPick["reason"]>();
    for (const pick of assignment.unplaced) {
      map.set(`${pick.studentNo}:${pick.groupId}:${pick.subjectId}`, pick.reason);
    }
    return map;
  }, [assignment.unplaced]);

  const rows = useMemo(() => {
    return [...students]
      .sort((left, right) => left.studentNo.localeCompare(right.studentNo))
      .map((student) => {
        const cells = columns.map((column): Cell => {
          const setup = assignment.setup.questions.find((item) => item.groupId === column.groupId);
          const picks = setup ? studentIncludedPicks(student, setup) : (student.picks[column.groupId] ?? []);
          if (!picks.includes(column.subjectId)) return { kind: "empty" };
          const placed = placement.get(`${student.studentNo}:${column.groupId}:${column.subjectId}`);
          if (placed) {
            return {
              kind: "placed",
              block: placed.block,
              label: blockLabel(placed.block),
              sectionLabel: placed.sectionLabel,
            };
          }
          const reason = unplacedMap.get(`${student.studentNo}:${column.groupId}:${column.subjectId}`);
          return { kind: "unplaced", reason: reason ?? "conflict" };
        });
        return { studentNo: student.studentNo, name: student.name, cells };
      });
  }, [students, columns, assignment.setup, placement, unplacedMap]);
  const unplacedRows = useMemo(() => rows.filter((row) => row.cells.some((cell) => cell.kind === "unplaced")), [rows]);
  const visibleRows = unplacedOnly ? unplacedRows : rows;

  return (
    <>
        {/* 스크롤 영역에 패딩을 두면 고정 헤더·열이 패딩 안쪽에 붙어 그 틈으로 내용이 비치므로, 패딩은 바깥에 둔다. */}
        <div className="flex min-h-0 flex-1 flex-col px-5 py-4">
          {columns.length > 0 ? (
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm">
              <label className="inline-flex cursor-pointer items-center gap-2 text-zinc-700">
                <input
                  type="checkbox"
                  checked={unplacedOnly}
                  onChange={(event) => setUnplacedOnly(event.target.checked)}
                  className="h-4 w-4 accent-violet-700"
                />
                미배정 학생만 보기
              </label>
              <span className="text-xs text-zinc-500">
                {unplacedOnly ? `미배정 학생 ${unplacedRows.length}명` : `학생 ${rows.length}명 · 미배정 학생 ${unplacedRows.length}명`}
              </span>
            </div>
          ) : null}
          {columns.length === 0 ? (
            <p className="text-sm text-zinc-500">표시할 교과가 없습니다.</p>
          ) : visibleRows.length === 0 ? (
            <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
              미배정 학생이 없습니다. 전체 학생을 보려면 「미배정 학생만 보기」를 끄세요.
            </p>
          ) : (
            <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-zinc-200">
            <table className="min-w-full border-separate border-spacing-0 text-sm">
              <thead>
                {/* 1행: 문항 제목(높이 h-8 고정, 2행이 top-8에 붙는다) / 2행: 교과명 */}
                <tr>
                  <th
                    rowSpan={2}
                    className="sticky left-0 top-0 z-30 w-20 min-w-20 max-w-20 border-b border-r border-zinc-200 bg-zinc-50 px-3 py-2 text-left text-xs font-medium text-zinc-500"
                  >
                    학번
                  </th>
                  <th
                    rowSpan={2}
                    className="sticky left-20 top-0 z-30 border-b border-r border-zinc-200 bg-zinc-50 px-3 py-2 text-left text-xs font-medium text-zinc-500"
                  >
                    이름
                  </th>
                  {groups.map((group, index) => (
                    <th
                      key={group.groupId}
                      colSpan={group.span}
                      className={`sticky top-0 z-20 h-8 border-b border-zinc-200 bg-zinc-100 px-2 py-1 text-center text-xs font-semibold text-zinc-700 ${
                        index > 0 ? "border-l border-l-zinc-300" : ""
                      }`}
                      title={group.title}
                    >
                      <span className="mx-auto block truncate" style={{ maxWidth: `${group.span * 5.5}rem` }}>
                        {group.title}
                      </span>
                    </th>
                  ))}
                </tr>
                <tr>
                  {columns.map((column, index) => (
                    <th
                      key={column.key}
                      className={`sticky top-8 z-20 border-b border-zinc-200 bg-zinc-50 px-2 py-2 text-center text-xs font-medium text-zinc-600 ${groupStart(index)}`}
                      title={`${column.questionTitle} · ${column.subject}`}
                    >
                      <span className="block max-w-[5.5rem] truncate">{column.subject}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row) => (
                  <tr key={row.studentNo} className="hover:bg-zinc-50/80">
                    <td className="sticky left-0 z-10 w-20 min-w-20 max-w-20 truncate border-b border-r border-zinc-100 bg-white px-3 py-1.5 tabular-nums text-zinc-600">
                      {row.studentNo}
                    </td>
                    <td className="sticky left-20 z-10 border-b border-r border-zinc-100 bg-white px-3 py-1.5 text-zinc-900">
                      <button
                        type="button"
                        onClick={() => setSelectedStudentNo(row.studentNo)}
                        className="block max-w-[6rem] truncate text-left font-medium text-violet-700 hover:underline"
                        title={`${row.name} 선택과목 보기`}
                      >
                        {row.name}
                      </button>
                    </td>
                    {row.cells.map((cell, index) => {
                      const column = columns[index];
                      const divider = groupStart(index);
                      if (cell.kind === "empty") {
                        return (
                          <td key={column.key} className={`border-b border-zinc-100 px-2 py-1.5 text-center text-zinc-300 ${divider}`}>
                            ·
                          </td>
                        );
                      }
                      if (cell.kind === "unplaced") {
                        return (
                          <td
                            key={column.key}
                            className={`border-b border-zinc-100 bg-amber-50 px-2 py-1.5 text-center text-xs font-semibold text-amber-700 ${divider}`}
                            title={UNPLACED_LABEL[cell.reason]}
                          >
                            미배정
                          </td>
                        );
                      }
                      return (
                        <td
                          key={column.key}
                          className={`border-b border-zinc-100 px-2 py-1.5 text-center font-semibold text-violet-700 ${divider}`}
                          title={`${cell.sectionLabel} · ${cell.label}블록`}
                        >
                          {cell.label}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}
        </div>

      {selectedStudent ? (
        <StudentPicksModal
          student={selectedStudent}
          original={originalStudents?.find((student) => student.studentNo === selectedStudent.studentNo) ?? null}
          published={published}
          assignment={assignment}
          onChangePick={onChangePick}
          onClose={() => setSelectedStudentNo(null)}
        />
      ) : null}
    </>
  );
}
