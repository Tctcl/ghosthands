import { useCallback, useEffect, useRef, useState } from "react";
import type { QuestionPrompt, QuestionReply } from "../../../shared/questions.js";

export interface QuestionsView {
  readonly questions: readonly QuestionPrompt[];
  /** Sends the user's reply to main; main removes the card through a questionDone event. */
  readonly answer: (id: string, reply: QuestionReply) => void;
}

/** Open ask_user questions as the main window sees them. */
export function useQuestions(): QuestionsView {
  const [questions, setQuestions] = useState<readonly QuestionPrompt[]>([]);
  const done = useRef(new Set<string>());

  useEffect(() => {
    let active = true;
    void window.ghosthands.agentsState().then(
      (state) => {
        if (!active) return;
        setQuestions((list) => {
          const byId = new Map(
            state.questions.filter((item) => !done.current.has(item.id)).map((item) => [item.id, item]),
          );
          for (const item of list) if (!byId.has(item.id)) byId.set(item.id, item);
          return [...byId.values()];
        });
      },
      () => undefined,
    );
    const unsubscribe = window.ghosthands.onAgentsEvent((event) => {
      if (event.kind === "question") {
        done.current.delete(event.question.id);
        setQuestions((list) =>
          list.some((item) => item.id === event.question.id) ? list : [...list, event.question],
        );
      } else if (event.kind === "questionDone") {
        done.current.add(event.id);
        setQuestions((list) => list.filter((item) => item.id !== event.id));
      }
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const answer = useCallback((id: string, reply: QuestionReply) => {
    window.ghosthands.answerQuestion(id, reply);
  }, []);

  return { questions, answer };
}
