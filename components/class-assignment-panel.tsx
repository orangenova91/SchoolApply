"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { ClassAssignmentAdjustModal } from "@/components/class-assignment-adjust-modal";
import type { AssignmentStudent } from "@/lib/assignment-data";
import type { AssignmentSetup } from "@/lib/assignment-setup";
import {
  SECTION_SIZE_WARNING,
  UNPLACED_LABEL,
  blockLabel,
  blockOffsets,
  precheck,
  type ClassAssignment,
  type ClassSection,
} from "@/lib/class-assignment";
import type { PublishedQuestion, PublishedSurvey } from "@/lib/published-survey";
import type { SurveyStatus } from "@/lib/survey-types";

const PRIMARY_BUTTON =
  "rounded-lg bg-violet-700 px-4 py-2 text-sm font-medium text-white hover:bg-violet-800 disabled:cursor-not-allowed disabled:opacity-50";
const SECONDARY_BUTTON =
  "rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50";

function formatTime(iso: string) {
  return new Date(iso).toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function sizeTone(size: number) {
  if (size > SECTION_SIZE_WARNING.max) return "border-red-300 bg-red-50 text-red-700";
  if (size < SECTION_SIZE_WARNING.min) return "border-amber-300 bg-amber-50 text-amber-800";
  return "border-zinc-200 bg-white text-zinc-800";
}

function QuestionResult({
  question,
  assignment,
  offset,
  studentName,
  subjectName,
}: {
  question: PublishedQuestion;
  assignment: ClassAssignment;
  offset: number;
  studentName: Map<string, string>;
  subjectName: Map<string, string>;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const value = assignment.setup.questions.find((item) => item.groupId === question.groupId);
  const sections = assignment.sections.filter((section) => section.groupId === question.groupId);
  const unplaced = assignment.unplaced.filter((pick) => pick.groupId === question.groupId);
  const selected = sections.find((section) => section.id === selectedId) ?? null;
  if (!value) return null;
  const blocks = [...Array(value.blockCount).keys()];
  const sizes = sections.map((section) => section.studentNos.length);
  const warned = sizes.filter((size) => size > SECTION_SIZE_WARNING.max || size < SECTION_SIZE_WARNING.min).length;
  const excluded = question.subjects.filter((subject) => value.excludedSubjectIds.includes(subject.id));
  const hasConflict = unplaced.some((pick) => pick.reason === "conflict");

  /** 시간 겹침: 이 교과 반이 있는 블록마다 학생이 이미 듣는 다른 교과 */
  function conflictSubjects(studentNo: string, subjectId: string) {
    const blocksOfSubject = new Set(sections.filter((s) => s.subjectId === subjectId).map((s) => s.block));
    const names = sections
      .filter((s) => blocksOfSubject.has(s.block) && s.studentNos.includes(studentNo))
      .sort((left, right) => left.block - right.block)
      .map((s) => `${blockLabel(offset + s.block)} ${subjectName.get(s.subjectId) ?? s.subjectId}`);
    return names;
  }

  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-zinc-100 pb-3">
        <h2 className="text-base font-semibold text-zinc-900">{question.title}</h2>
        <p className="text-xs text-zinc-500">
          {blockLabel(offset)}
          {value.blockCount > 1 ? `~${blockLabel(offset + value.blockCount - 1)}` : ""}블록 · 반 {sections.length}개
          {sizes.length > 0 ? ` · 반 인원 ${Math.min(...sizes)}~${Math.max(...sizes)}명` : ""}
          {" · "}
          <span className={unplaced.length > 0 ? "font-medium text-amber-700" : ""}>미배정 {unplaced.length}건</span>
          {warned > 0 ? <span className="font-medium text-amber-700"> · 인원 경고 {warned}반</span> : null}
        </p>
      </header>

      {excluded.length > 0 ? (
        <p className="mt-3 text-xs text-zinc-500">
          반편성 제외(시간표에 배치하지 않음): {excluded.map((subject) => subject.subject).join(", ")}
        </p>
      ) : null}

      <div className="mt-3 overflow-x-auto pb-1">
        <div
          className="grid gap-2"
          style={{ gridTemplateColumns: `repeat(${blocks.length}, minmax(9.5rem, 1fr))` }}
        >
          {blocks.map((block) => {
            const inBlock = sections
              .filter((section) => section.block === block)
              .sort((left, right) => left.label.localeCompare(right.label, "ko"));
            const students = inBlock.reduce((sum, section) => sum + section.studentNos.length, 0);
            return (
              <div key={block} className="flex flex-col gap-1.5 rounded-xl border border-zinc-100 bg-zinc-50 p-2">
                <div className="flex items-baseline justify-between gap-2 border-b border-zinc-200 px-1 pb-1.5">
                  <p className="text-sm font-semibold text-violet-700">{blockLabel(offset + block)}블록</p>
                  <p className="text-[11px] text-zinc-500">{students}명</p>
                </div>
                {inBlock.map((section) => (
                  <button
                    key={section.id}
                    type="button"
                    onClick={() => setSelectedId(section.id === selectedId ? null : section.id)}
                    aria-pressed={section.id === selectedId}
                    className={`flex items-baseline justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-sm transition hover:border-violet-400 ${sizeTone(
                      section.studentNos.length,
                    )} ${section.id === selectedId ? "ring-2 ring-violet-500" : ""}`}
                  >
                    <span className="min-w-0 truncate font-medium" title={section.label}>
                      {section.label}
                    </span>
                    <span className="shrink-0 tabular-nums text-xs opacity-80">{section.studentNos.length}명</span>
                  </button>
                ))}
              </div>
            );
          })}
        </div>
      </div>

      {selected ? (
        <SectionDetail section={selected} offset={offset} studentName={studentName} onClose={() => setSelectedId(null)} />
      ) : null}

      {unplaced.length > 0 ? (
        <div className="mt-4">
          <h3 className="text-sm font-semibold text-zinc-900">미배정 {unplaced.length}건</h3>
          {hasConflict ? (
            <p className="mt-1 text-xs text-zinc-500">
              시간 겹침은 지금 반 수·블록 수로는 피할 수 없는 경우입니다. 설정을 바꾸지 않으면 다시 편성해도 같은
              결과가 나옵니다. 겹친 교과 중 반이 1개뿐인 교과의 반을 늘리거나 블록 수를 늘려 보세요.
            </p>
          ) : null}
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
                {unplaced.map((pick) => (
                  <tr key={`${pick.studentNo}-${pick.subjectId}`} className="border-t border-zinc-100">
                    <td className="px-3 py-1.5 tabular-nums text-zinc-700">{pick.studentNo}</td>
                    <td className="px-3 py-1.5 text-zinc-900">{studentName.get(pick.studentNo) ?? ""}</td>
                    <td className="px-3 py-1.5 text-zinc-700">{subjectName.get(pick.subjectId) ?? pick.subjectId}</td>
                    <td className="px-3 py-1.5 text-amber-700">
                      {UNPLACED_LABEL[pick.reason]}
                      {pick.reason === "conflict" ? (
                        <span className="ml-1 text-xs text-zinc-500">
                          ({conflictSubjects(pick.studentNo, pick.subjectId).join(", ") || "자리 없음"})
                        </span>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function SectionDetail({
  section,
  offset,
  studentName,
  onClose,
}: {
  section: ClassSection;
  offset: number;
  studentName: Map<string, string>;
  onClose: () => void;
}) {
  const size = section.studentNos.length;
  const warning =
    size > SECTION_SIZE_WARNING.max
      ? `${SECTION_SIZE_WARNING.max}명을 넘습니다.`
      : size < SECTION_SIZE_WARNING.min
        ? `${SECTION_SIZE_WARNING.min}명보다 적습니다.`
        : null;
  return (
    <div className="mt-3 rounded-xl border border-violet-200 bg-violet-50/40 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-zinc-900">
          {blockLabel(offset + section.block)}블록 · {section.label} · {size}명
          {warning ? <span className="ml-2 text-xs font-medium text-amber-700">{warning}</span> : null}
        </p>
        <button type="button" onClick={onClose} className="text-xs font-medium text-zinc-500 hover:text-zinc-800">
          닫기
        </button>
      </div>
      <ul className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4 lg:grid-cols-6">
        {section.studentNos.map((studentNo) => (
          <li key={studentNo} className="truncate text-zinc-700">
            <span className="tabular-nums text-zinc-500">{studentNo}</span> {studentName.get(studentNo) ?? ""}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ClassAssignmentPanel({
  surveyId,
  status,
  published,
  students,
  setup,
  setupError,
  initialAssignment,
  stale,
}: {
  surveyId: string;
  status: SurveyStatus;
  published: PublishedSurvey;
  students: AssignmentStudent[];
  setup: AssignmentSetup | null;
  setupError: string | null;
  initialAssignment: ClassAssignment | null;
  stale: { setup: boolean; responses: boolean };
}) {
  const router = useRouter();
  const [assignment, setAssignment] = useState(initialAssignment);
  const [staleState, setStaleState] = useState(stale);
  const [busy, setBusy] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const checks = useMemo(() => (setup ? precheck(setup, published, students) : []), [setup, published, students]);
  const errors = checks.flatMap((check) => check.errors.map((error) => `${check.title}: ${error}`));
  const warnings = checks.flatMap((check) => check.warnings.map((warning) => `${check.title}: ${warning}`));
  const studentName = useMemo(() => new Map(students.map((student) => [student.studentNo, student.name])), [students]);
  const subjectName = useMemo(
    () => new Map(published.questions.flatMap((question) => question.subjects.map((subject) => [subject.id, subject.subject]))),
    [published],
  );
  const offsets = useMemo(
    () => (assignment ? blockOffsets(assignment.setup, published) : new Map<number, number>()),
    [assignment, published],
  );

  const lockNotice =
    status === "assigned"
      ? "배정 완료 상태라 다시 편성할 수 없습니다."
      : status !== "closed"
        ? "설문을 마감한 뒤에 반을 편성할 수 있습니다."
        : null;
  const canSolve = status === "closed" && setup !== null && errors.length === 0 && students.length > 0 && !busy;
  const canAdjust = status === "closed" && assignment !== null && !busy;

  async function solve() {
    if (assignment && !window.confirm("지금 반 편성을 지우고 새로 편성할까요?")) return;
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch(`/api/surveys/${surveyId}/class-assignment`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "solve" }),
      });
      const data = (await response.json().catch(() => ({}))) as { classAssignment?: ClassAssignment; error?: string };
      if (!response.ok || !data.classAssignment) throw new Error(data.error ?? "반 편성에 실패했습니다.");
      setAssignment(data.classAssignment);
      setStaleState({ setup: false, responses: false });
      const unplaced = data.classAssignment.unplaced.length;
      setMessage({ tone: "ok", text: unplaced > 0 ? `편성했습니다. 미배정 ${unplaced}건이 있습니다.` : "편성했습니다." });
      router.refresh();
    } catch (error) {
      setMessage({ tone: "error", text: error instanceof Error ? error.message : "반 편성에 실패했습니다." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {lockNotice ? (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">{lockNotice}</p>
      ) : null}

      <section className="flex flex-col gap-3 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm text-zinc-600">
            <p>
              편성 대상: 응답을 제출한 학생 <span className="font-semibold text-zinc-900">{students.length}명</span>
              {setup ? ` · 학급 ${setup.classCount}개` : ""}
            </p>
            <p className="mt-0.5 text-xs text-zinc-500">
              선택 개수가 맞지 않거나 응답하지 않은 학생은 편성에서 빠집니다. 응답 확인 단계에서 먼저 정리해 주세요.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={SECONDARY_BUTTON} disabled={!canAdjust} onClick={() => setAdjustOpen(true)}>
              미세조정
            </button>
            <button type="button" className={PRIMARY_BUTTON} disabled={!canSolve} onClick={() => void solve()}>
              {busy ? "편성 중… (최대 1~2분)" : assignment ? "다시 편성" : "자동 편성 실행"}
            </button>
          </div>
        </div>

        {!setup ? (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            {setupError ? `반편성 설정을 다시 저장해 주세요. (${setupError}) ` : "반편성 설정을 먼저 저장해 주세요. "}
            <Link href={`/surveys/${surveyId}/assign-settings`} className="font-medium underline">
              반편성 설정으로
            </Link>
          </p>
        ) : null}

        {errors.length > 0 ? (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            <p className="font-medium">편성 전에 반편성 설정을 고쳐 주세요.</p>
            <ul className="mt-1 list-disc pl-5">
              {errors.map((error) => (
                <li key={error}>{error}</li>
              ))}
            </ul>
            <Link href={`/surveys/${surveyId}/assign-settings`} className="mt-1 inline-block font-medium underline">
              반편성 설정으로
            </Link>
          </div>
        ) : null}

        {warnings.length > 0 ? (
          <details className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            <summary className="cursor-pointer font-medium">확인할 점 {warnings.length}개 (편성은 할 수 있습니다)</summary>
            <ul className="mt-1 list-disc pl-5">
              {warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          </details>
        ) : null}

        {assignment && (staleState.setup || staleState.responses) ? (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            {staleState.setup && staleState.responses
              ? "편성한 뒤에 반편성 설정과 응답이 바뀌었습니다."
              : staleState.setup
                ? "편성한 뒤에 반편성 설정이 바뀌었습니다."
                : "편성한 뒤에 학생 응답이 바뀌었습니다."}{" "}
            다시 편성해 주세요.
          </p>
        ) : null}

        {message ? (
          <p className={`text-sm ${message.tone === "error" ? "text-red-600" : "text-emerald-700"}`}>{message.text}</p>
        ) : null}

        {assignment ? (
          <p className="text-xs text-zinc-500">
            마지막 편성 {formatTime(assignment.solvedAt)} · 반 {assignment.sections.length}개 · 미배정 {assignment.unplaced.length}건
            {assignment.timeLimited ? " · 계산 시간 제한에 걸려 가장 좋은 결과가 아닐 수 있습니다" : ""}
            {" · "}
            반 인원 경고 기준: {SECTION_SIZE_WARNING.max}명 초과, {SECTION_SIZE_WARNING.min}명 미만
          </p>
        ) : null}
      </section>

      {assignment
        ? published.questions.map((question) => (
            <QuestionResult
              key={question.groupId}
              question={question}
              assignment={assignment}
              offset={offsets.get(question.groupId) ?? 0}
              studentName={studentName}
              subjectName={subjectName}
            />
          ))
        : null}

      <div className="sticky bottom-0 z-10 rounded-2xl border border-zinc-200 bg-white/95 px-5 py-3 shadow-sm backdrop-blur">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href={`/surveys/${surveyId}/assign-settings`}
            className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
          >
            ← 이전: 반편성 설정
          </Link>
        </div>
      </div>

      {adjustOpen && assignment ? (
        <ClassAssignmentAdjustModal
          surveyId={surveyId}
          published={published}
          students={students}
          assignment={assignment}
          onClose={() => setAdjustOpen(false)}
          onSaved={(next) => {
            setAssignment(next);
            setMessage({
              tone: "ok",
              text:
                next.unplaced.length > 0
                  ? `미세조정을 저장했습니다. 미배정 ${next.unplaced.length}건이 있습니다.`
                  : "미세조정을 저장했습니다.",
            });
            setAdjustOpen(false);
            router.refresh();
          }}
        />
      ) : null}
    </div>
  );
}
