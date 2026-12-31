import { useId, useState, type FormEvent } from "react";
import type { QuestionPrompt, QuestionReply } from "../../../shared/questions.js";
import { kindIcon, questionDeviceKind } from "../deviceKind";
import { Icon } from "../Icons";

/**
 * One ask_user card. The question is plain text from an agent, so it is rendered as text
 * and never as HTML or a link. Nothing takes focus on mount, so new questions cannot pull
 * the keyboard away while the user is typing somewhere else.
 */
export function QuestionCard({
  question,
  onAnswer,
}: {
  question: QuestionPrompt;
  onAnswer: (reply: QuestionReply) => void;
}) {
  const titleId = useId();
  const inputId = useId();
  const [text, setText] = useState("");
  const choices = question.choices ?? [];
  const deviceKind = questionDeviceKind(question.serial, question.deviceName);

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (text.length === 0) return;
    const value = text;
    setText("");
    onAnswer({ kind: "text", text: value });
  };

  return (
    <section className="question-card" aria-labelledby={titleId} data-secret={question.secret ? "true" : "false"}>
      <div className="question-head">
        <span className="swatch" style={{ background: `var(--agent-${question.slot})` }} aria-hidden="true" />
        <span className="label question-agent">{question.agentName}</span>
        {question.verified === true && <span className="chip label">verified</span>}
        {question.deviceName !== undefined && (
          <span className="question-device">
            {deviceKind !== undefined && (
              <span className="question-device-icon" aria-hidden="true">
                <Icon name={kindIcon(deviceKind)} size="xs" />
              </span>
            )}
            {question.deviceName}
          </span>
        )}
      </div>
      {question.secret && <p className="small question-warning">Only share this if you started this task.</p>}
      <p id={titleId} className="body question-text">
        {question.question}
      </p>
      {choices.length > 0 && (
        <div className="question-choices" role="group" aria-label="Choices">
          {choices.map((choice, index) => (
            <button
              key={`${index}-${choice}`}
              type="button"
              className="btn"
              onClick={() => onAnswer({ kind: "choice", index })}
            >
              {choice}
            </button>
          ))}
        </div>
      )}
      {question.allowText && (
        <form className="question-form" onSubmit={submit}>
          <label className="sr-only" htmlFor={inputId}>
            {question.secret ? "Secret answer" : "Answer"}
          </label>
          <input
            id={inputId}
            className="input"
            type={question.secret ? "password" : "text"}
            value={text}
            onChange={(event) => setText(event.currentTarget.value)}
            placeholder={question.secret ? "Type the secret" : "Type your answer"}
            autoComplete="off"
            spellCheck={false}
          />
          <button
            type="submit"
            className="btn primary"
            disabled={text.length === 0}
            title={text.length === 0 ? "Type an answer first." : undefined}
          >
            Send
          </button>
        </form>
      )}
      <div className="question-actions">
        <button type="button" className="btn ghost" onClick={() => onAnswer({ kind: "decline" })}>
          Decline
        </button>
      </div>
    </section>
  );
}
