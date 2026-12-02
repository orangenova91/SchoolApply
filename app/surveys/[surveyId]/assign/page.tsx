import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getServerSession } from "@/lib/session";
import { getSurvey, getSurveyFlow } from "@/lib/surveys";

export default async function SurveyAssignPage({
  params,
}: {
  params: Promise<{ surveyId: string }>;
}) {
  const session = await getServerSession();
  if (!session) redirect("/login");

  const { surveyId } = await params;
  const survey = await getSurvey(session.accountId, surveyId);
  if (!survey) notFound();

  const { published } = await getSurveyFlow(session.accountId, surveyId);
  if (!published) redirect(`/surveys/${surveyId}/distribute`);

  return (
    <div className="flex flex-1 flex-col items-center bg-zinc-50 px-4 py-8">
      <main className="flex w-full max-w-6xl flex-col gap-6">
        <header className="text-center">
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">반 편성</h1>
        </header>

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
      </main>
    </div>
  );
}
