import { NextResponse } from "next/server";
import { loadAssignmentContext, responsesKey } from "@/lib/assignment-data";
import { parseSetup } from "@/lib/assignment-setup";
import { CLASS_ASSIGNMENT_VERSION, precheck, type ClassAssignment } from "@/lib/class-assignment";
import { solveClassAssignment } from "@/lib/class-assignment-solver";
import { getSessionFromRequest } from "@/lib/session";
import { getSurveyAssignmentSetup, saveSurveyClassAssignment } from "@/lib/surveys";

export const maxDuration = 120;

type RouteContext = {
  params: Promise<{ surveyId: string }>;
};

const CLOSED_ONLY = "설문을 마감한 뒤에 반을 편성할 수 있습니다.";

/** action: solve(저장한 반편성 설정으로 자동 편성) */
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
  if (body.action !== "solve") return NextResponse.json({ error: "알 수 없는 요청입니다." }, { status: 400 });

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
