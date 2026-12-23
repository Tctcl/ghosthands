import type { QuestionPrompt, QuestionReply } from "../../../shared/questions.js";
import { QuestionCard } from "./QuestionCard";
import "./questions.css";

/** Corner stack of open ask_user cards, shown on every page of the main window. */
export function QuestionDock({
  questions,
  onAnswer,
}: {
  questions: readonly QuestionPrompt[];
  onAnswer: (id: string, reply: QuestionReply) => void;
}) {
  if (questions.length === 0) return null;
  return (
    <aside className="questions-dock" aria-label="Agent questions">
      {questions.map((question) => (
        <QuestionCard
          key={question.id}
          question={question}
          onAnswer={(reply) => onAnswer(question.id, reply)}
        />
      ))}
    </aside>
  );
}
