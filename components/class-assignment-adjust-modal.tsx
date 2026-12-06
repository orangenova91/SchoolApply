"use client";

import { useMemo, useState } from "react";
import { ClassAssignmentMatrixView } from "@/components/class-assignment-matrix-view";
import type { AssignmentStudent } from "@/lib/assignment-data";
import {
  SECTION_SIZE_WARNING,
  UNPLACED_LABEL,
  blockLabel,
  applyPickChange,
  blockOffsets,
  changedStudents,
  checkClassAssignment,
  movableTargets,
  moveStudentToSection,
  removeStudentFromSection,
  type ClassAssignment,
  type ClassSection,
  type MoveSource,
  type UnplacedPick,
} from "@/lib/class-assignment";
import type { PublishedSurvey } from "@/lib/published-survey";

const PRIMARY_BUTTON =
  "rounded-lg bg-violet-700 px-4 py-2 text-sm font-medium text-white hover:bg-violet-800 disabled:cursor-not-allowed disabled:opacity-50";
const SECONDARY_BUTTON =
  "rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50";

function sizeTone(size: number) {
  if (size > SECTION_SIZE_WARNING.max) return "border-red-300 bg-red-50 text-red-700";
  if (size < SECTION_SIZE_WARNING.min) return "border-amber-300 bg-amber-50 text-amber-800";
  return "border-zinc-200 bg-white text-zinc-800";
}

type Selection =
  | { kind: "section"; sectionId: string; studentNo: string }
  | { kind: "unplaced"; groupId: number; subjectId: string; studentNo: string };

function selectionSource(selection: Selection): MoveSource {
  return selection.kind === "section"
    ? { kind: "section", sectionId: selection.sectionId }
    : { kind: "unplaced", groupId: selection.groupId, subjectId: selection.subjectId };
}

export function ClassAssignmentAdjustModal({
  surveyId,
  published,
  students,
  assignment,
  onClose,
  onSaved,
}: {
  surveyId: string;
  published: PublishedSurvey;
  students: AssignmentStudent[];
  assignment: ClassAssignment;
  onClose: () => void;
  onSaved: (assignment: ClassAssignment) => void;
}) {
  const [draft, setDraft] = useState(() => structuredClone(assignment));
  /** 선택과목을 바꾼 학생이 반영된 학생 목록. 미세조정을 저장할 때 응답도 함께 저장한다. */
  const [draftStudents, setDraftStudents] = useState(students);
  const [tabGroupId, setTabGroupId] = useState(published.questions[0]?.groupId ?? 0);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [openSectionId, setOpenSectionId] = useState<string | null>(null);
  /** student: 학생 × 교과 표(선택과목 바꾸기) / section: 블록별 반(학생 옮기기·미배정 배치) */
  const [view, setView] = useState<"student" | "section">("student");
  /** 학생별 보기에서 선택과목 모달을 연 학생 */
  const [picksStudentNo, setPicksStudentNo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const studentName = useMemo(() => new Map(students.map((student) => [student.studentNo, student.name])), [students]);
  const pickChanged = useMemo(() => changedStudents(students, draftStudents), [students, draftStudents]);
  const subjectName = useMemo(
    () => new Map(published.questions.flatMap((question) => question.subjects.map((subject) => [subject.id, subject.subject]))),
    [published],
  );
  const offsets = useMemo(() => blockOffsets(draft.setup, published), [draft.setup, published]);
  const dirty = useMemo(
    () => JSON.stringify(draft.sections) !== JSON.stringify(assignment.sections) || pickChanged.length > 0,
    [draft.sections, assignment.sections, pickChanged.length],
  );
  const live = useMemo(
    () => checkClassAssignment(draft.setup, published, draftStudents, draft.sections),
    [draft.setup, draft.sections, published, draftStudents],
  );

  const question = published.questions.find((item) => item.groupId === tabGroupId) ?? published.questions[0];
  const setupQuestion = draft.setup.questions.find((item) => item.groupId === question?.groupId);
  const offset = question ? (offsets.get(question.groupId) ?? 0) : 0;
  const sections = draft.sections.filter((section) => section.groupId === question?.groupId);
  const unplaced = live.unplaced.filter((pick) => pick.groupId === question?.groupId);
  const blocks = setupQuestion ? [...Array(setupQuestion.blockCount).keys()] : [];

  const targets = selection
    ? movableTargets(draft.sections, selectionSource(selection), selection.studentNo)
    : [];
  const targetIds = new Set(targets.map((section) => section.id));

  function applySections(next: ClassSection[]) {
    const checked = checkClassAssignment(draft.setup, published, draftStudents, next);
    setDraft((prev) => ({ ...prev, sections: next, unplaced: checked.unplaced }));
    setSelection(null);
    setMessage(null);
  }

  function selectStudent(next: Selection) {
    setSelection((prev) =>
      prev &&
      prev.kind === next.kind &&
      prev.studentNo === next.studentNo &&
      (prev.kind === "section"
        ? next.kind === "section" && prev.sectionId === next.sectionId
        : next.kind === "unplaced" && prev.groupId === next.groupId && prev.subjectId === next.subjectId)
        ? null
        : next,
    );
    setMessage(null);
  }

  function moveTo(sectionId: string) {
    if (!selection) return;
    const result = moveStudentToSection(draft.sections, selectionSource(selection), selection.studentNo, sectionId);
    if (!result.ok) {
      setMessage({ tone: "error", text: result.error });
      return;
    }
    applySections(result.sections);
    setOpenSectionId(sectionId);
    setMessage({ tone: "ok", text: "옮겼습니다. 저장해야 반영됩니다." });
  }

  function unplaceSelected() {
    if (!selection || selection.kind !== "section") return;
    const result = removeStudentFromSection(draft.sections, selection.sectionId, selection.studentNo);
    if (!result.ok) {
      setMessage({ tone: "error", text: result.error });
      return;
    }
    applySections(result.sections);
    setMessage({ tone: "ok", text: "미배정으로 돌렸습니다. 저장해야 반영됩니다." });
  }

  /** 선택과목 모달에서 교과를 바꾼다. 실패하면 오류 문구를 돌려준다. */
  function changePick(studentNo: string, groupId: number, fromSubjectId: string, toSectionId: string): string | null {
    const target = published.questions.find((item) => item.groupId === groupId);
    const value = draft.setup.questions.find((item) => item.groupId === groupId);
    const student = draftStudents.find((item) => item.studentNo === studentNo);
    if (!target || !value || !student) return "학생 또는 문항을 찾지 못했습니다.";
    const result = applyPickChange(draft.sections, target, value, student, fromSubjectId, toSectionId);
    if (!result.ok) return result.error;
    const nextStudents = draftStudents.map((item) => (item.studentNo === studentNo ? result.student : item));
    const checked = checkClassAssignment(draft.setup, published, nextStudents, result.sections);
    setDraftStudents(nextStudents);
    setDraft((prev) => ({ ...prev, sections: result.sections, unplaced: checked.unplaced }));
    setSelection(null);
    setMessage({ tone: "ok", text: "선택과목을 바꿨습니다. 미세조정을 저장하면 학생 응답도 함께 저장됩니다." });
    return null;
  }

  /** 미배정 띠에서 고르면 보고 있는 화면에서 바로 해결 작업으로 이어 준다. */
  function focusUnplaced(pick: UnplacedPick) {
    setMessage(null);
    if (view === "student") {
      setPicksStudentNo(pick.studentNo);
      return;
    }
    setTabGroupId(pick.groupId);
    setOpenSectionId(null);
    setSelection({ kind: "unplaced", groupId: pick.groupId, subjectId: pick.subjectId, studentNo: pick.studentNo });
  }

  function requestClose() {
    if (busy) return;
    if (dirty && !window.confirm("저장하지 않은 미세조정이 있습니다. 닫을까요?")) return;
    onClose();
  }

  async function save() {
    if (live.problems.length > 0) {
      setMessage({ tone: "error", text: live.problems[0] });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch(`/api/surveys/${surveyId}/class-assignment`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "adjust",
          sections: draft.sections,
          responses: pickChanged.map((student) => ({
            studentNo: student.studentNo,
            answers: published.questions.map((item) => ({
              groupId: item.groupId,
              subjectIds: student.picks[item.groupId] ?? [],
            })),
            expectedRevision: student.revision,
          })),
        }),
      });
      const data = (await response.json().catch(() => ({}))) as { classAssignment?: ClassAssignment; error?: string };
      if (!response.ok || !data.classAssignment) throw new Error(data.error ?? "미세조정을 저장하지 못했습니다.");
      onSaved(data.classAssignment);
    } catch (error) {
      setMessage({ tone: "error", text: error instanceof Error ? error.message : "미세조정을 저장하지 못했습니다." });
    } finally {
      setBusy(false);
    }
  }

  if (!question || !setupQuestion) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="class-adjust-title"
      onClick={requestClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
    >
      <div
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-zinc-100 px-5 py-4">
          <div>
            <h2 id="class-adjust-title" className="text-base font-semibold text-zinc-900">
              반 편성 미세조정
            </h2>
            <p className="mt-1 text-sm text-zinc-600">
              {view === "student"
                ? "학생별로 배정 블록을 봅니다. 이름을 누르면 선택과목을 보고, 시간표에 들어갈 수 있는 교과로 바꿀 수 있습니다."
                : "학생을 고른 뒤 같은 교과 반을 누르면 이동합니다. 시간 겹치는 반은 선택할 수 없습니다."}
            </p>
          </div>
          <button type="button" onClick={requestClose} disabled={busy} className={SECONDARY_BUTTON}>
            닫기
          </button>
        </div>

        <div className="flex items-center gap-1 border-b border-zinc-100 px-5 py-2" role="tablist" aria-label="보기">
          {(
            [
              ["student", "학생별"],
              ["section", "반별"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={view === key}
              onClick={() => {
                setView(key);
                setPicksStudentNo(null);
                setSelection(null);
                setOpenSectionId(null);
                setMessage(null);
              }}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
                view === key ? "bg-violet-700 text-white" : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* 미배정 띠: 두 보기 공통. 누르면 학생별은 선택과목 모달, 반별은 그 학생을 골라 넣을 반을 보여 준다. */}
        {live.unplaced.length > 0 ? (
          <div className="flex items-start gap-2 border-b border-amber-100 bg-amber-50/60 px-5 py-2">
            <p className="shrink-0 pt-1 text-xs font-semibold text-amber-800">미배정 {live.unplaced.length}건</p>
            <div className="flex max-h-[3.75rem] min-w-0 flex-1 flex-wrap gap-1.5 overflow-y-auto">
              {live.unplaced.map((pick) => {
                const selected =
                  view === "section" &&
                  selection?.kind === "unplaced" &&
                  selection.studentNo === pick.studentNo &&
                  selection.groupId === pick.groupId &&
                  selection.subjectId === pick.subjectId;
                return (
                  <button
                    key={`${pick.groupId}-${pick.studentNo}-${pick.subjectId}`}
                    type="button"
                    onClick={() => focusUnplaced(pick)}
                    title={
                      view === "student" ? "선택과목 보기·바꾸기" : "이 학생을 골라 넣을 수 있는 반 보기"
                    }
                    className={`rounded-full border px-2.5 py-0.5 text-xs ${
                      selected
                        ? "border-violet-500 bg-violet-100 text-violet-900"
                        : "border-amber-200 bg-white text-zinc-700 hover:border-amber-400"
                    }`}
                  >
                    <span className="tabular-nums text-zinc-500">{pick.studentNo}</span>{" "}
                    {studentName.get(pick.studentNo) ?? ""} · {subjectName.get(pick.subjectId) ?? pick.subjectId}{" "}
                    <span className="text-amber-700">({UNPLACED_LABEL[pick.reason]})</span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <p className="border-b border-zinc-100 px-5 py-1.5 text-xs text-emerald-700">미배정 없음</p>
        )}

        {view === "student" ? (
          <ClassAssignmentMatrixView
            published={published}
            students={draftStudents}
            originalStudents={students}
            assignment={{ ...draft, unplaced: live.unplaced }}
            onChangePick={changePick}
            selectedStudentNo={picksStudentNo}
            onSelectStudent={setPicksStudentNo}
          />
        ) : (
        <>
        <div className="flex gap-1 overflow-x-auto border-b border-zinc-100 px-5 pt-3">
          {published.questions.map((item) => {
            const active = item.groupId === question.groupId;
            const count = live.unplaced.filter((pick) => pick.groupId === item.groupId).length;
            return (
              <button
                key={item.groupId}
                type="button"
                onClick={() => {
                  setTabGroupId(item.groupId);
                  setSelection(null);
                  setOpenSectionId(null);
                  setMessage(null);
                }}
                className={`shrink-0 rounded-t-lg border border-b-0 px-3 py-2 text-sm font-medium ${
                  active
                    ? "border-zinc-200 bg-white text-violet-700"
                    : "border-transparent bg-zinc-50 text-zinc-600 hover:text-zinc-900"
                }`}
              >
                {item.title}
                {count > 0 ? <span className="ml-1 text-xs text-amber-700">미배정 {count}</span> : null}
              </button>
            );
          })}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {selection ? (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-violet-200 bg-violet-50/60 px-3 py-2 text-sm text-violet-900">
              <p>
                선택:{" "}
                <span className="font-semibold tabular-nums">{selection.studentNo}</span>{" "}
                {studentName.get(selection.studentNo) ?? ""}
                <span className="ml-2 text-violet-700">
                  · {subjectName.get(selection.kind === "section"
                    ? draft.sections.find((section) => section.id === selection.sectionId)?.subjectId ?? ""
                    : selection.subjectId) ?? ""}
                  {selection.kind === "unplaced" ? " (미배정)" : ""}
                </span>
                {targets.length === 0 ? (
                  <span className="ml-2 text-amber-700">옮길 수 있는 같은 교과 반이 없습니다.</span>
                ) : (
                  <span className="ml-2 text-zinc-600">이동 가능 반 {targets.length}개 · 반을 눌러 이동</span>
                )}
              </p>
              <div className="flex gap-2">
                {selection.kind === "section" ? (
                  <button type="button" onClick={unplaceSelected} className={SECONDARY_BUTTON}>
                    미배정으로
                  </button>
                ) : null}
                <button type="button" onClick={() => setSelection(null)} className={SECONDARY_BUTTON}>
                  선택 해제
                </button>
              </div>
            </div>
          ) : (
            <p className="mb-3 text-sm text-zinc-500">반을 열어 학생을 고르거나, 아래 미배정 목록에서 학생을 고르세요.</p>
          )}

          <div className="overflow-x-auto pb-1">
            <div
              className="grid gap-2"
              style={{ gridTemplateColumns: `repeat(${Math.max(blocks.length, 1)}, minmax(10rem, 1fr))` }}
            >
              {blocks.map((block) => {
                const inBlock = sections
                  .filter((section) => section.block === block)
                  .sort((left, right) => left.label.localeCompare(right.label, "ko"));
                const total = inBlock.reduce((sum, section) => sum + section.studentNos.length, 0);
                return (
                  <div key={block} className="flex flex-col gap-1.5 rounded-xl border border-zinc-100 bg-zinc-50 p-2">
                    <div className="flex items-baseline justify-between gap-2 border-b border-zinc-200 px-1 pb-1.5">
                      <p className="text-sm font-semibold text-violet-700">{blockLabel(offset + block)}블록</p>
                      <p className="text-[11px] text-zinc-500">{total}명</p>
                    </div>
                    {inBlock.map((section) => {
                      const isTarget = targetIds.has(section.id);
                      const isOpen = openSectionId === section.id;
                      return (
                        <div key={section.id} className="flex flex-col gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              if (selection && isTarget) {
                                moveTo(section.id);
                                return;
                              }
                              setOpenSectionId(isOpen ? null : section.id);
                            }}
                            className={`flex items-baseline justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-sm transition ${sizeTone(
                              section.studentNos.length,
                            )} ${isTarget ? "ring-2 ring-emerald-500 hover:border-emerald-500" : "hover:border-violet-400"} ${
                              isOpen ? "ring-2 ring-violet-500" : ""
                            }`}
                          >
                            <span className="min-w-0 truncate font-medium" title={section.label}>
                              {section.label}
                              {isTarget ? " ← 이동" : ""}
                            </span>
                            <span className="shrink-0 tabular-nums text-xs opacity-80">{section.studentNos.length}명</span>
                          </button>
                          {isOpen ? (
                            <ul className="max-h-48 overflow-y-auto rounded-lg border border-zinc-200 bg-white px-2 py-1.5 text-sm">
                              {section.studentNos.length === 0 ? (
                                <li className="px-1 py-1 text-xs text-zinc-500">학생이 없습니다.</li>
                              ) : (
                                section.studentNos.map((studentNo) => {
                                  const selected =
                                    selection?.kind === "section" &&
                                    selection.sectionId === section.id &&
                                    selection.studentNo === studentNo;
                                  return (
                                    <li key={studentNo}>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          selectStudent({ kind: "section", sectionId: section.id, studentNo })
                                        }
                                        className={`flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-violet-50 ${
                                          selected ? "bg-violet-100 font-medium text-violet-900" : "text-zinc-700"
                                        }`}
                                      >
                                        <span className="tabular-nums text-zinc-500">{studentNo}</span>
                                        <span className="truncate">{studentName.get(studentNo) ?? ""}</span>
                                      </button>
                                    </li>
                                  );
                                })
                              )}
                            </ul>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>

          {unplaced.length > 0 ? (
            <div className="mt-4">
              <h3 className="text-sm font-semibold text-zinc-900">미배정 {unplaced.length}건</h3>
              <p className="mt-1 text-xs text-zinc-500">학생을 고른 뒤 초록 표시된 반을 누르면 배치합니다.</p>
              <div className="mt-2 overflow-x-auto rounded-lg border border-zinc-200">
                <table className="w-full text-left text-sm">
                  <thead className="bg-zinc-50 text-xs text-zinc-500">
                    <tr>
                      <th className="px-3 py-2 font-medium">학번</th>
                      <th className="px-3 py-2 font-medium">이름</th>
                      <th className="px-3 py-2 font-medium">교과</th>
                      <th className="px-3 py-2 font-medium">사유</th>
                    </tr>
                  </thead>
                  <tbody>
                    {unplaced.map((pick) => {
                      const selected =
                        selection?.kind === "unplaced" &&
                        selection.studentNo === pick.studentNo &&
                        selection.subjectId === pick.subjectId;
                      return (
                        <tr
                          key={`${pick.studentNo}-${pick.subjectId}`}
                          className={`border-t border-zinc-100 ${selected ? "bg-violet-50" : ""}`}
                        >
                          <td className="px-3 py-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                selectStudent({
                                  kind: "unplaced",
                                  groupId: pick.groupId,
                                  subjectId: pick.subjectId,
                                  studentNo: pick.studentNo,
                                })
                              }
                              className="tabular-nums text-violet-700 hover:underline"
                            >
                              {pick.studentNo}
                            </button>
                          </td>
                          <td className="px-3 py-1.5 text-zinc-900">{studentName.get(pick.studentNo) ?? ""}</td>
                          <td className="px-3 py-1.5 text-zinc-700">{subjectName.get(pick.subjectId) ?? pick.subjectId}</td>
                          <td className="px-3 py-1.5 text-amber-700">{UNPLACED_LABEL[pick.reason]}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </div>
        </>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-100 px-5 py-3">
          <p className={`text-sm ${message?.tone === "error" ? "text-red-600" : message ? "text-emerald-700" : "text-zinc-500"}`}>
            {message?.text ??
              (live.problems[0] ??
                (dirty
                  ? `변경 사항이 있습니다.${pickChanged.length > 0 ? ` (학생 응답 변경 ${pickChanged.length}명 포함)` : ""} 저장하면 반영됩니다.`
                  : "아직 변경한 내용이 없습니다."))}
          </p>
          <div className="flex gap-2">
            <button type="button" onClick={requestClose} disabled={busy} className={SECONDARY_BUTTON}>
              취소
            </button>
            <button
              type="button"
              onClick={() => void save()}
              disabled={busy || !dirty || live.problems.length > 0}
              className={PRIMARY_BUTTON}
            >
              {busy ? "저장 중…" : "미세조정 저장"}
            </button>
          </div>
        </div>
      </div>

    </div>
  );
}
