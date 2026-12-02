import { notFound, redirect } from "next/navigation";
import { AssignSetupPanel } from "@/components/assign-setup-panel";
import { loadAssignmentContext } from "@/lib/assignment-data";
import { detectClassCount, reconcileSetup } from "@/lib/assignment-setup";
import { getServerSession } from "@/lib/session";
import { getSurveyAssignmentSetup } from "@/lib/surveys";

export default async function SurveyAssignSettingsPage({
  params,
}: {
  params: Promise<{ surveyId: string }>;
}) {
  const session = await getServerSession();
  if (!session) redirect("/login");

  const { surveyId } = await params;
  const [data, savedSetup] = await Promise.all([
    loadAssignmentContext(session.accountId, surveyId),
    getSurveyAssignmentSetup(session.accountId, surveyId),
  ]);
  if (!data) notFound();
  if (!data.published) redirect(`/surveys/${surveyId}/distribute`);
  const { survey, published, results, students } = data;

  const detectedClassCount = detectClassCount(results.students.map((student) => student.studentNo));
  const setup = reconcileSetup(savedSetup, published, students, detectedClassCount);

  return (
    <div className="flex flex-1 flex-col items-center bg-zinc-50 px-4 py-8">
      <main className="flex w-full max-w-6xl flex-col gap-6">
        <header className="text-center">
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">반편성 설정</h1>
          <p className="mt-2 text-sm text-zinc-600">
            설문 문항마다 반편성할 교과, 블록 수, 교과별 반 수를 정합니다.
          </p>
        </header>
        <AssignSetupPanel
          surveyId={survey.id}
          status={survey.status}
          published={published}
          students={students}
          detectedClassCount={detectedClassCount}
          initialSetup={setup}
          saved={savedSetup !== null}
        />
      </main>
    </div>
  );
}
