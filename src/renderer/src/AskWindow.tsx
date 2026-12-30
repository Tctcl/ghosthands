import { useEffect, useRef, useState } from "react";
import type { PermissionAnswer, PermissionPrompt } from "../../shared/agents.js";
import { PermissionDialog } from "./PermissionDialog";

/** A question that just appeared under the pointer must not take the click meant for the page below. */
const SETTLE_MS = 700;

function Question({ prompt, onAnswer }: { prompt: PermissionPrompt; onAnswer: (answer: PermissionAnswer) => void }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), SETTLE_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div inert={!ready}>
      <PermissionDialog prompt={prompt} onAnswer={onAnswer} />
    </div>
  );
}

/** The small window over the user's own browser or an app, with the question of the agent that works there. */
export function AskWindow() {
  const [prompts, setPrompts] = useState<readonly PermissionPrompt[]>([]);
  const answered = useRef(new Set<string>());
  const take = (id: string): void => setPrompts((list) => list.filter((item) => item.id !== id));

  useEffect(() => {
    document.title = "Ghosthands question";
    const unsubscribe = window.ghosthands.onAgentsEvent((event) => {
      if (event.kind === "permissionDone") {
        answered.current.add(event.id);
        take(event.id);
      }
    });
    const load = async (): Promise<void> => {
      const waiting = await window.ghosthands.waitingQuestions();
      setPrompts(waiting.filter(({ id }) => !answered.current.has(id)));
    };
    const stop = window.ghosthands.onAgentsEvent((event) => {
      if (event.kind === "permission") void load();
    });
    void load();
    return () => {
      unsubscribe();
      stop();
    };
  }, []);

  const prompt = prompts[0];
  if (prompt === undefined) return null;
  const answer = (reply: PermissionAnswer): void => {
    answered.current.add(prompt.id);
    window.ghosthands.answerPermission(prompt.id, reply);
    take(prompt.id);
  };
  return (
    <div className="ask-shell">
      <Question key={prompt.id} prompt={prompt} onAnswer={answer} />
    </div>
  );
}
