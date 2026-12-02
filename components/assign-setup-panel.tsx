"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { TrackBadge } from "@/components/subject-shared";
import type { AssignmentStudent } from "@/lib/assignment-data";
import {
  SETUP_LIMITS,
  defaultBlockCount,
  defaultQuestionSetup,
  questionSubjects,
  totalSections,
  type AssignmentSetup,
  type SetupQuestion,
} from "@/lib/assignment-setup";
import type { PublishedQuestion, PublishedSurvey } from "@/lib/published-survey";
import type { SurveyStatus } from "@/lib/survey-types";

const INPUT_CLASS =
  "w-20 rounded-lg border border-zinc-300 px-2 py-1.5 text-sm text-zinc-900 outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-100 disabled:bg-zinc-50 disabled:text-zinc-500";
const OUTLINE_BUTTON =
  "rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50";
const PRIMARY_BUTTON =
  "rounded-lg bg-violet-700 px-4 py-2 text-sm font-medium text-white hover:bg-violet-800 disabled:cursor-not-allowed disabled:opacity-50";

function NumberField({
  value,
  min,
  max,
  disabled,
  label,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  disabled: boolean;
  label: string;
  onChange: (value: number) => void;
}) {
  return (
    <input
      type="number"
      inputMode="numeric"
      aria-label={label}
      min={min}
      max={max}
      value={value}
      disabled={disabled}
      onChange={(event) => {
        const next = Math.trunc(Number(event.target.value));
        if (Number.isFinite(next)) onChange(Math.max(min, Math.min(max, next)));
      }}
      className={INPUT_CLASS}
    />
  );
}

function StepTitle({ step, title, hint }: { step: string; title: string; hint?: string }) {
  return (
    <div className="flex flex-wrap items-baseline gap-2">
      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-violet-100 text-[11px] font-semibold text-violet-700">
        {step}
      </span>
      <h3 className="text-sm font-semibold text-zinc-900">{title}</h3>
      {hint ? <p className="text-xs text-zinc-500">{hint}</p> : null}
    </div>
  );
}

function QuestionSection({
  index,
  question,
  value,
  published,
  students,
  classCount,
  disabled,
  onChange,
}: {
  index: number;
  question: PublishedQuestion;
  value: SetupQuestion;
  published: PublishedSurvey;
  students: AssignmentStudent[];
  classCount: number;
  disabled: boolean;
  onChange: (next: SetupQuestion) => void;
}) {
  const subjects = useMemo(
    () => questionSubjects(published, students, question.groupId),
    [published, students, question.groupId],
  );
  const excluded = new Set(value.excludedSubjectIds);
  const included = subjects.filter((subject) => !excluded.has(subject.id)).sort((a, b) => b.demand - a.demand);
  const autoBlocks = defaultBlockCount(question, students, excluded);
  const target = value.blockCount * classCount;
  const total = totalSections(value);
  const diff = total - target;

  /** 포함 교과나 블록 수가 바뀌면 그 아래 단계를 다시 자동 계산한다. */
  function toggleSubject(subjectId: string) {
    const next = excluded.has(subjectId)
      ? value.excludedSubjectIds.filter((id) => id !== subjectId)
      : [...value.excludedSubjectIds, subjectId];
    if (next.length === subjects.length) return;
    onChange(defaultQuestionSetup(question, students, classCount, published, next));
  }

  function setBlocks(blockCount: number) {
    onChange(defaultQuestionSetup(question, students, classCount, published, value.excludedSubjectIds, blockCount));
  }

  function setSections(subjectId: string, count: number) {
    onChange({ ...value, sectionCounts: { ...value.sectionCounts, [subjectId]: count } });
  }

  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-zinc-100 pb-3">
        <h2 className="text-base font-semibold text-zinc-900">
          {index + 1}. {question.title}
        </h2>
        <p className="text-xs text-zinc-500">
          {question.subjects.length}과목 중 {question.pickCount}과목 선택 · 제출 {students.length}명
        </p>
      </header>

      <div className="mt-4 flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <StepTitle
            step="a"
            title="반편성할 교과"
            hint="제출한 학생 전원이 고른 교과는 학급 단위로 수업하므로 처음에 빼 두었습니다."
          />
          <div className="overflow-x-auto rounded-lg border border-zinc-200">
            <table className="w-full text-left text-sm">
              <thead className="bg-zinc-50 text-xs text-zinc-500">
                <tr>
                  <th className="w-16 px-3 py-2 font-medium">포함</th>
                  <th className="px-3 py-2 font-medium">교과</th>
                  <th className="px-3 py-2 font-medium">구분</th>
                  <th className="px-3 py-2 text-right font-medium">신청</th>
                  <th className="px-3 py-2 text-right font-medium">비율</th>
                </tr>
              </thead>
              <tbody>
                {subjects.map((subject) => {
                  const checked = !excluded.has(subject.id);
                  return (
                    <tr key={subject.id} className={`border-t border-zinc-100 ${checked ? "" : "bg-zinc-50 text-zinc-400"}`}>
                      <td className="px-3 py-1.5">
                        <input
                          type="checkbox"
                          aria-label={`${subject.subject} 반편성에 포함`}
                          checked={checked}
                          disabled={disabled || (checked && included.length === 1)}
                          onChange={() => toggleSubject(subject.id)}
                          className="h-4 w-4 accent-violet-700"
                        />
                      </td>
                      <td className={`px-3 py-1.5 ${checked ? "text-zinc-900" : ""}`}>
                        {subject.subject}
                        {subject.common ? (
                          <span className="ml-2 rounded bg-zinc-100 px-1.5 py-0.5 text-[11px] text-zinc-500">전원 선택</span>
                        ) : null}
                      </td>
                      <td className="px-3 py-1.5">
                        <TrackBadge track={subject.track} />
                      </td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{subject.demand}명</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{Math.round(subject.share * 100)}%</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <StepTitle step="b" title="블록 수" hint="학생 한 명이 반편성 교과 중 듣는 교과 수만큼 블록을 만듭니다." />
          <div className="flex flex-wrap items-center gap-3">
            <NumberField
              label={`${question.title} 블록 수`}
              value={value.blockCount}
              min={1}
              max={SETUP_LIMITS.blocks}
              disabled={disabled}
              onChange={setBlocks}
            />
            <span className="text-sm text-zinc-600">블록</span>
            {value.blockCount !== autoBlocks ? (
              <button type="button" className={OUTLINE_BUTTON} disabled={disabled} onClick={() => setBlocks(autoBlocks)}>
                자동값({autoBlocks}블록)으로
              </button>
            ) : (
              <span className="text-xs text-zinc-500">자동 계산값</span>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <StepTitle
              step="c"
              title="교과별 반 수"
              hint={`총 반 수 목표: 블록 ${value.blockCount} × 학급 ${classCount} = ${target}반`}
            />
            <button
              type="button"
              className={OUTLINE_BUTTON}
              disabled={disabled}
              onClick={() => setBlocks(value.blockCount)}
            >
              반 수 다시 자동 계산
            </button>
          </div>
          <div className="overflow-x-auto rounded-lg border border-zinc-200">
            <table className="w-full text-left text-sm">
              <thead className="bg-zinc-50 text-xs text-zinc-500">
                <tr>
                  <th className="px-3 py-2 font-medium">교과</th>
                  <th className="px-3 py-2 text-right font-medium">신청</th>
                  <th className="px-3 py-2 font-medium">반 수</th>
                  <th className="px-3 py-2 text-right font-medium">반당 평균</th>
                </tr>
              </thead>
              <tbody>
                {included.map((subject) => {
                  const count = value.sectionCounts[subject.id] ?? 0;
                  return (
                    <tr key={subject.id} className="border-t border-zinc-100">
                      <td className="px-3 py-1.5 text-zinc-900">{subject.subject}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{subject.demand}명</td>
                      <td className="px-3 py-1.5">
                        <NumberField
                          label={`${subject.subject} 반 수`}
                          value={count}
                          min={0}
                          max={SETUP_LIMITS.sectionsPerSubject}
                          disabled={disabled}
                          onChange={(next) => setSections(subject.id, next)}
                        />
                      </td>
                      <td className="px-3 py-1.5 text-right tabular-nums text-zinc-600">
                        {count > 0 ? `${(subject.demand / count).toFixed(1)}명` : subject.demand > 0 ? "개설 안 함" : "-"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t border-zinc-200 bg-zinc-50 text-sm">
                  <td className="px-3 py-2 font-medium text-zinc-700">합계</td>
                  <td />
                  <td className="px-3 py-2 font-semibold tabular-nums text-zinc-900">
                    {total} / {target}반
                  </td>
                  <td
                    className={`px-3 py-2 text-right text-xs ${diff === 0 ? "text-emerald-700" : "text-amber-700"}`}
                  >
                    {diff === 0 ? "목표와 같음" : diff > 0 ? `목표보다 ${diff}반 많음` : `목표보다 ${-diff}반 적음`}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}

export function AssignSetupPanel({
  surveyId,
  status,
  published,
  students,
  detectedClassCount,
  initialSetup,
  saved,
}: {
  surveyId: string;
  status: SurveyStatus;
  published: PublishedSurvey;
  students: AssignmentStudent[];
  detectedClassCount: number;
  initialSetup: AssignmentSetup;
  saved: boolean;
}) {
  const router = useRouter();
  const [setup, setSetup] = useState(initialSetup);
  const [dirty, setDirty] = useState(!saved);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "ok"; text: string } | null>(null);
  const disabled = status !== "closed" || busy;
  const lockNotice =
    status === "assigned"
      ? "반 편성을 확정해 설정을 바꿀 수 없습니다. 반 편성 단계에서 확정을 취소하면 고칠 수 있습니다."
      : status !== "closed"
        ? "설문을 마감한 뒤에 반편성을 설정할 수 있습니다."
        : null;

  function update(next: AssignmentSetup) {
    setSetup(next);
    setDirty(true);
    setMessage(null);
  }

  function setClassCount(classCount: number) {
    update({
      ...setup,
      classCount,
      questions: published.questions.map((question) => {
        const current = setup.questions.find((item) => item.groupId === question.groupId)!;
        return defaultQuestionSetup(question, students, classCount, published, current.excludedSubjectIds, current.blockCount);
      }),
    });
  }

  function setQuestion(next: SetupQuestion) {
    update({ ...setup, questions: setup.questions.map((item) => (item.groupId === next.groupId ? next : item)) });
  }

  async function save(goNext: boolean) {
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch(`/api/surveys/${surveyId}/assignment-setup`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ setup }),
      });
      const data = (await response.json().catch(() => ({}))) as { setup?: AssignmentSetup; error?: string };
      if (!response.ok || !data.setup) throw new Error(data.error ?? "반편성 설정을 저장하지 못했습니다.");
      setSetup(data.setup);
      setDirty(false);
      if (goNext) {
        router.push(`/surveys/${surveyId}/assign`);
      } else {
        setMessage({ tone: "ok", text: "저장했습니다." });
        router.refresh();
      }
    } catch (error) {
      setMessage({ tone: "error", text: error instanceof Error ? error.message : "반편성 설정을 저장하지 못했습니다." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {lockNotice ? (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">{lockNotice}</p>
      ) : null}
      {students.length === 0 ? (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          제출한 응답이 없어 신청 인원이 모두 0명입니다.
        </p>
      ) : null}

      <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-base font-semibold text-zinc-900">학급 수</h2>
          <NumberField
            label="학급 수"
            value={setup.classCount}
            min={1}
            max={SETUP_LIMITS.classCount}
            disabled={disabled}
            onChange={setClassCount}
          />
          <span className="text-sm text-zinc-600">학급</span>
          <p className="text-xs text-zinc-500">
            학생 명단에서 {detectedClassCount}개 학급을 찾았습니다. 학급 수를 바꾸면 모든 문항의 반 수를 다시 계산합니다.
          </p>
        </div>
      </section>

      {published.questions.map((question, index) => {
        const value = setup.questions.find((item) => item.groupId === question.groupId);
        if (!value) return null;
        return (
          <QuestionSection
            key={question.groupId}
            index={index}
            question={question}
            value={value}
            published={published}
            students={students}
            classCount={setup.classCount}
            disabled={disabled}
            onChange={setQuestion}
          />
        );
      })}

      <div className="sticky bottom-0 z-10 rounded-2xl border border-zinc-200 bg-white/95 px-5 py-3 shadow-sm backdrop-blur">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href={`/surveys/${surveyId}/results`}
            className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
          >
            ← 이전: 응답 확인
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            {message ? (
              <span className={`text-sm ${message.tone === "error" ? "text-red-600" : "text-emerald-700"}`}>
                {message.text}
              </span>
            ) : dirty && status === "closed" ? (
              <span className="text-sm text-amber-700">저장하지 않은 변경이 있습니다.</span>
            ) : null}
            {status === "closed" ? (
              <>
                <button type="button" className={OUTLINE_BUTTON} disabled={disabled || !dirty} onClick={() => save(false)}>
                  저장
                </button>
                <button type="button" className={PRIMARY_BUTTON} disabled={disabled} onClick={() => save(true)}>
                  저장하고 다음: 반 편성 →
                </button>
              </>
            ) : (
              <Link href={`/surveys/${surveyId}/assign`} className={PRIMARY_BUTTON}>
                다음: 반 편성 →
              </Link>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
