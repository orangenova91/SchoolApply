import { NextResponse } from "next/server";
import { loadAssignmentContext, responsesKey } from "@/lib/assignment-data";
import { parseSetup } from "@/lib/assignment-setup";
import {
  CLASS_ASSIGNMENT_VERSION,
  checkClassAssignment,
  precheck,
  sameSectionStructure,
  type ClassAssignment,
  type ClassSection,
} from "@/lib/class-assignment";
import { solveClassAssignment } from "@/lib/class-assignment-solver";
import { parseAnswers, type ResponseAnswer } from "@/lib/published-survey";
import { saveResponse } from "@/lib/responses";
import { getSessionFromRequest } from "@/lib/session";
import { getSurveyAssignmentSetup, getSurveyClassAssignment, saveSurveyClassAssignment } from "@/lib/surveys";

export const maxDuration = 120;

type RouteContext = {
  params: Promise<{ surveyId: string }>;
};

const CLOSED_ONLY = "설문을 마감한 뒤에 반을 편성할 수 있습니다.";

function parseSections(value: unknown): ClassSection[] | null {
  if (!Array.isArray(value)) return null;
  const sections: ClassSection[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") return null;
    const row = item as Record<string, unknown>;
    if (
      typeof row.id !== "string" ||
      typeof row.groupId !== "number" ||
      typeof row.subjectId !== "string" ||
      typeof row.block !== "number" ||
      typeof row.label !== "string" ||
      !Array.isArray(row.studentNos) ||
      !row.studentNos.every((no) => typeof no === "string")
    ) {
      return null;
    }
    const studentNos = row.studentNos as string[];
    if (new Set(studentNos).size !== studentNos.length) return null;
    sections.push({
      id: row.id,
      groupId: row.groupId,
      subjectId: row.subjectId,
      block: row.block,
      label: row.label,
      studentNos,
    });
  }
  return sections;
}

type ResponseChange = { studentNo: string; answers: unknown; expectedRevision: number | null };

/** 미세조정과 함께 저장할 학생 응답 변경. 없으면 빈 목록 */
function parseResponseChanges(value: unknown): ResponseChange[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return null;
  const changes: ResponseChange[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") return null;
    const row = item as Record<string, unknown>;
    const revision = row.expectedRevision;
    if (typeof row.studentNo !== "string" || !(revision === null || (Number.isInteger(revision) && (revision as number) > 0))) {
      return null;
    }
    changes.push({ studentNo: row.studentNo, answers: row.answers, expectedRevision: revision as number | null });
  }
  if (new Set(changes.map((change) => change.studentNo)).size !== changes.length) return null;
  return changes;
}

/** action: solve(자동 편성) | adjust(미세조정 저장, 학생 응답 변경 포함) */
export async function POST(request: Request, context: RouteContext) {
  const session = await getSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = ((await request.json()) ?? {}) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "요청 본문이 올바르지 않습니다." }, { status: 400 });
  }
  if (body.action !== "solve" && body.action !== "adjust") {
    return NextResponse.json({ error: "알 수 없는 요청입니다." }, { status: 400 });
  }

  const { surveyId } = await context.params;
  try {
    const [data, savedSetup] = await Promise.all([
      loadAssignmentContext(session.accountId, surveyId),
      getSurveyAssignmentSetup(session.accountId, surveyId),
    ]);
    if (!data) return NextResponse.json({ error: "조사를 찾을 수 없습니다." }, { status: 404 });
    if (!data.published) {
      return NextResponse.json({ error: "배포를 시작한 조사만 반을 편성할 수 있습니다." }, { status: 409 });
    }
    const { survey, published, students } = data;
    if (survey.status === "assigned") {
      return NextResponse.json({ error: "확정한 반 편성입니다. 확정을 취소한 뒤에 고쳐 주세요." }, { status: 409 });
    }
    if (survey.status !== "closed") return NextResponse.json({ error: CLOSED_ONLY }, { status: 409 });

    if (body.action === "adjust") {
      const existing = await getSurveyClassAssignment(session.accountId, surveyId);
      if (!existing) {
        return NextResponse.json({ error: "먼저 자동 편성을 실행해 주세요." }, { status: 409 });
      }
      const sections = parseSections(body.sections);
      if (!sections || !sameSectionStructure(existing.sections, sections)) {
        return NextResponse.json({ error: "반 구조는 그대로 두고 학생만 옮겨 주세요." }, { status: 400 });
      }
      const known = new Set(students.map((student) => student.studentNo));
      for (const section of sections) {
        for (const studentNo of section.studentNos) {
          if (!known.has(studentNo)) {
            return NextResponse.json({ error: `편성 대상이 아닌 학생(${studentNo})이 포함되어 있습니다.` }, { status: 400 });
          }
        }
      }

      // 학생 응답 변경: 모두 검증한 뒤에 저장한다.
      const changes = parseResponseChanges(body.responses);
      if (!changes) return NextResponse.json({ error: "응답 변경 형식이 올바르지 않습니다." }, { status: 400 });
      const byNo = new Map(students.map((student) => [student.studentNo, student]));
      const updates: { studentNo: string; answers: ResponseAnswer[]; expectedRevision: number | null }[] = [];
      for (const change of changes) {
        const student = byNo.get(change.studentNo);
        if (!student) {
          return NextResponse.json({ error: `편성 대상이 아닌 학생(${change.studentNo})입니다.` }, { status: 400 });
        }
        if (student.revision !== change.expectedRevision) {
          return NextResponse.json(
            { error: `그사이 ${change.studentNo} 학생의 응답이 바뀌었습니다. 새로고침한 뒤 다시 고쳐 주세요.` },
            { status: 409 },
          );
        }
        const parsed = parseAnswers(change.answers, published);
        if (!parsed.ok) return NextResponse.json({ error: `${change.studentNo}: ${parsed.error}` }, { status: 400 });
        // 반편성에서 뺀 교과는 블록과 상관없어 이 화면에서 바꾸지 않는다.
        for (const value of existing.setup.questions) {
          const excluded = new Set(value.excludedSubjectIds);
          const before = (student.picks[value.groupId] ?? []).filter((id) => excluded.has(id)).sort().join(",");
          const after = (parsed.value.find((answer) => answer.groupId === value.groupId)?.subjectIds ?? [])
            .filter((id) => excluded.has(id))
            .sort()
            .join(",");
          if (before !== after) {
            return NextResponse.json({ error: `${change.studentNo}: 반편성에서 뺀 교과는 바꿀 수 없습니다.` }, { status: 400 });
          }
        }
        updates.push({ studentNo: change.studentNo, answers: parsed.value, expectedRevision: change.expectedRevision });
      }
      const nextStudents = students.map((student) => {
        const update = updates.find((item) => item.studentNo === student.studentNo);
        if (!update) return student;
        return {
          ...student,
          picks: Object.fromEntries(update.answers.map((answer) => [answer.groupId, answer.subjectIds])),
        };
      });

      const { problems, unplaced } = checkClassAssignment(existing.setup, published, nextStudents, sections);
      if (problems.length > 0) {
        return NextResponse.json({ error: problems[0] }, { status: 422 });
      }

      for (const update of updates) {
        const saved = await saveResponse(surveyId, update.studentNo, update.answers, "teacher", update.expectedRevision);
        if (!saved) {
          return NextResponse.json(
            { error: `그사이 ${update.studentNo} 학생의 응답이 바뀌어 저장하지 못했습니다. 새로고침한 뒤 다시 고쳐 주세요.` },
            { status: 409 },
          );
        }
      }

      // 편성이 지금 응답과 맞는 상태였을 때만 지문을 새 응답 기준으로 바꾼다.
      // (이미 다른 응답 변경으로 다시 편성이 필요한 상태였다면 그 표시를 지우지 않는다.)
      const wasFresh = existing.responsesKey === responsesKey(students);
      const classAssignment: ClassAssignment = {
        ...existing,
        responsesKey: wasFresh ? responsesKey(nextStudents) : existing.responsesKey,
        sections,
        unplaced,
        solvedAt: new Date().toISOString(),
      };
      if (!(await saveSurveyClassAssignment(session.accountId, surveyId, classAssignment))) {
        return NextResponse.json({ error: CLOSED_ONLY }, { status: 409 });
      }
      return NextResponse.json({ classAssignment });
    }

    if (!savedSetup) {
      return NextResponse.json({ error: "반편성 설정을 먼저 저장해 주세요." }, { status: 409 });
    }
    if (students.length === 0) {
      return NextResponse.json({ error: "제출한 응답이 없어 반을 편성할 수 없습니다." }, { status: 409 });
    }
    const parsed = parseSetup(savedSetup, published);
    if (!parsed.ok) {
      return NextResponse.json({ error: `반편성 설정을 다시 저장해 주세요. (${parsed.error})` }, { status: 409 });
    }
    const setup = { ...parsed.value, updatedAt: savedSetup.updatedAt };
    const blocking = precheck(setup, published, students).flatMap((check) =>
      check.errors.map((error) => `${check.title}: ${error}`),
    );
    if (blocking.length > 0) return NextResponse.json({ error: blocking[0] }, { status: 409 });

    let solved;
    try {
      solved = await solveClassAssignment(setup, published, students);
    } catch (error) {
      const message = error instanceof Error ? error.message : "편성 계산에 실패했습니다.";
      return NextResponse.json({ error: message }, { status: 422 });
    }
    const classAssignment: ClassAssignment = {
      version: CLASS_ASSIGNMENT_VERSION,
      setup,
      responsesKey: responsesKey(students),
      sections: solved.sections,
      unplaced: solved.unplaced,
      solvedAt: new Date().toISOString(),
      timeLimited: solved.timeLimited,
    };
    if (!(await saveSurveyClassAssignment(session.accountId, surveyId, classAssignment))) {
      return NextResponse.json({ error: CLOSED_ONLY }, { status: 409 });
    }
    return NextResponse.json({ classAssignment });
  } catch (error) {
    console.error("class assignment request failed:", error);
    return NextResponse.json({ error: "반 편성을 저장하지 못했습니다." }, { status: 503 });
  }
}
