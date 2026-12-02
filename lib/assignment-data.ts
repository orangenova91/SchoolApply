import { loadSurveyResults } from "@/lib/results";
import { getSurvey, getSurveyFlow } from "@/lib/surveys";

/** 반편성에 쓰는 학생. picks는 문항(groupId)별로 고른 과목 id */
export type AssignmentStudent = { studentNo: string; name: string; picks: Record<number, string[]> };

/** 반편성에 쓰는 자료. 집계에 들어가는(제출한) 응답만 쓴다. */
export async function loadAssignmentContext(ownerId: string, surveyId: string) {
  const survey = await getSurvey(ownerId, surveyId);
  if (!survey) return null;
  const { published } = await getSurveyFlow(ownerId, surveyId);
  if (!published) return { survey, published: null } as const;
  const results = await loadSurveyResults(surveyId, published);
  const students: AssignmentStudent[] = results.students
    .filter((student) => student.state === "submitted")
    .map(({ studentNo, name, picks }) => ({ studentNo, name, picks }));
  return { survey, published, results, students };
}
