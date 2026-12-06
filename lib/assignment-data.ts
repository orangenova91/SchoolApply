import { createHash } from "node:crypto";
import { loadSurveyResults } from "@/lib/results";
import { getSurvey, getSurveyFlow } from "@/lib/surveys";

/**
 * 반편성에 쓰는 학생. picks는 문항(groupId)별로 고른 과목 id.
 * revision은 응답 저장 번호로, 반편성 화면에서 응답을 고칠 때 그사이 바뀌었는지 확인하는 데 쓴다.
 */
export type AssignmentStudent = {
  studentNo: string;
  name: string;
  picks: Record<number, string[]>;
  revision: number | null;
};

/** 반편성에 쓰는 자료. 집계에 들어가는(제출한) 응답만 쓴다. */
export async function loadAssignmentContext(ownerId: string, surveyId: string) {
  const survey = await getSurvey(ownerId, surveyId);
  if (!survey) return null;
  const { published } = await getSurveyFlow(ownerId, surveyId);
  if (!published) return { survey, published: null } as const;
  const results = await loadSurveyResults(surveyId, published);
  const students: AssignmentStudent[] = results.students
    .filter((student) => student.state === "submitted")
    .map(({ studentNo, name, picks, revision }) => ({ studentNo, name, picks, revision }));
  return { survey, published, results, students };
}

/** 제출 응답 지문. 학번 순으로 문항별 고른 과목을 이어 붙여 해시한다. */
export function responsesKey(students: AssignmentStudent[]) {
  const text = [...students]
    .sort((left, right) => left.studentNo.localeCompare(right.studentNo))
    .map((student) => {
      const picks = Object.keys(student.picks)
        .map(Number)
        .sort((a, b) => a - b)
        .map((groupId) => `${groupId}:${[...student.picks[groupId]].sort().join(",")}`)
        .join("|");
      return `${student.studentNo}=${picks}`;
    })
    .join(";");
  return createHash("sha256").update(text).digest("hex");
}
