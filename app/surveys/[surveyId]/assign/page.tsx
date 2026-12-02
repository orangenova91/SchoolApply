import { notFound, redirect } from "next/navigation";
import { ClassAssignmentPanel } from "@/components/class-assignment-panel";
import { loadAssignmentContext, responsesKey } from "@/lib/assignment-data";
import { parseSetup } from "@/lib/assignment-setup";
import { getServerSession } from "@/lib/session";
import { getSurveyAssignmentSetup, getSurveyClassAssignment } from "@/lib/surveys";

export default async function SurveyAssignPage({
  params,
}: {
  params: Promise<{ surveyId: string }>;
}) {
  const session = await getServerSession();
  if (!session) redirect("/login");

  const { surveyId } = await params;
  const [data, savedSetup, classAssignment] = await Promise.all([
    loadAssignmentContext(session.accountId, surveyId),
    getSurveyAssignmentSetup(session.accountId, surveyId),
    getSurveyClassAssignment(session.accountId, surveyId),
  ]);
  if (!data) notFound();
  if (!data.published) redirect(`/surveys/${surveyId}/distribute`);
  const { survey, published, students } = data;

  const parsedSetup = savedSetup ? parseSetup(savedSetup, published) : null;
  const setup = parsedSetup?.ok ? { ...parsedSetup.value, updatedAt: savedSetup?.updatedAt } : null;
  const setupError = parsedSetup && !parsedSetup.ok ? parsedSetup.error : null;
  const stale = classAssignment
    ? {
        setup: classAssignment.setup.updatedAt !== savedSetup?.updatedAt,
        responses: classAssignment.responsesKey !== responsesKey(students),
      }
    : { setup: false, responses: false };

  return (
    <div className="flex flex-1 flex-col items-center bg-zinc-50 px-4 py-8">
      <main className="flex w-full max-w-6xl flex-col gap-6">
        <header className="text-center">
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">반 편성</h1>
          <p className="mt-2 text-sm text-zinc-600">
            반편성 설정대로 반을 블록에 나누어 두고, 시간이 겹치지 않도록 학생을 배정합니다.
          </p>
        </header>
        <ClassAssignmentPanel
          surveyId={survey.id}
          status={survey.status}
          published={published}
          students={students}
          setup={setup}
          setupError={setupError}
          initialAssignment={classAssignment}
          stale={stale}
        />
      </main>
    </div>
  );
}
