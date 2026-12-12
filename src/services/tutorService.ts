import { apiPost } from "./apiClient";

export interface TutorAnswer {
  answer: string;
  provider: string;
  model: string;
}

const TUTOR_REQUEST_TIMEOUT_MS = 65_000;

interface TutorQuestion {
  question: string;
}

export async function askQuantumTutor(question: string): Promise<TutorAnswer> {
  const response = await apiPost<TutorAnswer, TutorQuestion>("/tutor/ask", {
    question,
  }, TUTOR_REQUEST_TIMEOUT_MS);
  return response.data;
}
