import { NextResponse } from "next/server";
import { parseSetup, type AssignmentSetup } from "@/lib/assignment-setup";
import { getSessionFromRequest } from "@/lib/session";
import { getSurvey, getSurveyFlow, saveSurveyAssignmentSetup } from "@/lib/surveys";

type RouteContext = {
  params: Promise<{ surveyId: string }>;
};

export async function PUT(request: Request, context: RouteContext) {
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

  const { surveyId } = await context.params;
  try {
    const survey = await getSurvey(session.accountId, surveyId);
    if (!survey) return NextResponse.json({ error: "조사를 찾을 수 없습니다." }, { status: 404 });
    if (survey.status === "assigned") {
      return NextResponse.json({ error: "확정한 반 편성입니다. 확정을 취소한 뒤에 고쳐 주세요." }, { status: 409 });
    }
    if (survey.status !== "closed") {
      return NextResponse.json({ error: "설문을 마감한 뒤에 반편성을 설정할 수 있습니다." }, { status: 409 });
    }
    const { published } = await getSurveyFlow(session.accountId, surveyId);
    if (!published) {
      return NextResponse.json({ error: "배포를 시작한 조사만 반편성을 설정할 수 있습니다." }, { status: 409 });
    }

    const parsed = parseSetup(body.setup, published);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const setup: AssignmentSetup = { ...parsed.value, updatedAt: new Date().toISOString() };
    if (!(await saveSurveyAssignmentSetup(session.accountId, surveyId, setup))) {
      return NextResponse.json({ error: "설문을 마감한 뒤에 반편성을 설정할 수 있습니다." }, { status: 409 });
    }
    return NextResponse.json({ setup });
  } catch (error) {
    console.error("assignment setup save failed:", error);
    return NextResponse.json({ error: "반편성 설정을 저장하지 못했습니다." }, { status: 503 });
  }
}
