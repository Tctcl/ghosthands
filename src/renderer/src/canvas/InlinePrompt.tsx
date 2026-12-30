import { useId, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { PermissionAnswer, PermissionPrompt } from "../../../shared/agents.js";
import { lightHint, permissionChoices } from "../permissionChoices";
import { riskyTapCopy } from "../riskyTap";
import { useAppNames } from "../useAppNames";
import { toViewNormalized, type QuarterTurn } from "../../../shared/screen.js";
import type { AgentPoint } from "./useAgentPoints";

const PROMPT_MAX_WIDTH = 236;
const PROMPT_ESTIMATE_HEIGHT = 156;
const PROMPT_MARGIN = 8;

export function promptTitle(prompt: PermissionPrompt): string {
  if (prompt.desktopApp !== undefined) {
    if (prompt.tap !== undefined) return `${prompt.agentName} wants to click "${prompt.tap.label}".`;
    const use = prompt.capability === "view" ? "see" : "control";
    if (prompt.desktopApp === "") return `${prompt.agentName} wants to ${use} apps on this computer.`;
    const app = prompt.desktopApp.split(/[\\/]/).at(-1);
    return `${prompt.agentName} wants to ${use} ${app === undefined || app === "" ? prompt.desktopApp : app}.`;
  }
  if (prompt.tap !== undefined) return `${prompt.agentName} wants to tap "${prompt.tap.label}".`;
  if (prompt.needsUserClick === true) {
    return `${prompt.agentName} needs your click: ${prompt.requestTitle ?? "an action"}.`;
  }
  switch (prompt.capability) {
    case "view":
      return `${prompt.agentName} wants to see this screen.`;
    case "control":
      return `${prompt.agentName} wants to control this device.`;
    case "front_camera":
      return `${prompt.agentName} wants to use the front camera.`;
    case "back_camera":
      return `${prompt.agentName} wants to use the back camera.`;
    case "mic":
      return `${prompt.agentName} wants to use the microphone.`;
    case "device_audio":
      return `${prompt.agentName} wants to listen to device audio.`;
    case "clipboard":
      return `${prompt.agentName} wants to use the device clipboard.`;
    case "notifications":
      return `${prompt.agentName} wants to read this device's notifications.`;
    case "files":
      return `${prompt.agentName} wants to use files on this phone.`;
    case "rescue":
      return `${prompt.agentName} wants to use rescue tools.`;
    case "admin":
      return `${prompt.agentName} wants to change tokens or permissions.`;
  }
}

/** A permission request shown next to the agent's cursor on the panel it wants to act on. */
export function InlinePermissionPrompt({
  prompt,
  point,
  bodyRef,
  turn,
  stackIndex = 0,
  onAnswer,
}: {
  readonly prompt: PermissionPrompt;
  readonly point: AgentPoint;
  readonly bodyRef: RefObject<HTMLDivElement | null>;
  /** How far the picture is turned in the window. */
  readonly turn: QuarterTurn;
  readonly stackIndex?: number;
  readonly onAnswer: (id: string, answer: PermissionAnswer) => void;
}) {
  const titleId = useId();
  const risky = riskyTapCopy(prompt, useAppNames(prompt.tap === undefined ? [] : [prompt.tap.app]));
  const hint = lightHint(prompt);
  const promptRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ readonly left: number; readonly top: number }>();

  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (body === null) return;
    const measure = (): void => {
      const bodyRect = body.getBoundingClientRect();
      const promptRect = promptRef.current;
      const width = promptRect === null ? PROMPT_MAX_WIDTH : promptRect.offsetWidth;
      const height = promptRect === null ? PROMPT_ESTIMATE_HEIGHT : promptRect.offsetHeight;
      const canvas = body.querySelector<HTMLCanvasElement>("canvas.display");
      let left: number;
      let top: number;
      if (canvas !== null && canvas.width > 0 && canvas.height > 0) {
        const rect = canvas.getBoundingClientRect();
        const view = toViewNormalized({ x: point.x / canvas.width, y: point.y / canvas.height }, turn);
        const x = rect.left - bodyRect.left + view.x * rect.width;
        const y = rect.top - bodyRect.top + view.y * rect.height;
        left = x - width + 14;
        top = y - height - 10;
      } else {
        left = bodyRect.width / 2 - width / 2;
        top = bodyRect.height / 2 - height / 2;
      }
      const maxLeft = Math.max(PROMPT_MARGIN, bodyRect.width - width - PROMPT_MARGIN);
      const maxTop = Math.max(PROMPT_MARGIN, bodyRect.height - height - PROMPT_MARGIN);
      setPosition({
        left: Math.min(maxLeft, Math.max(PROMPT_MARGIN, left)),
        top: Math.min(maxTop, Math.max(PROMPT_MARGIN, top + stackIndex * 22)),
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(body);
    const canvas = body.querySelector<HTMLCanvasElement>("canvas.display");
    if (canvas !== null) observer.observe(canvas);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [bodyRef, point.x, point.y, stackIndex, turn]);

  return (
    <div
      ref={promptRef}
      className="inline-prompt"
      role="alertdialog"
      aria-labelledby={titleId}
      style={{ left: position?.left ?? 12, top: position?.top ?? 12, visibility: position === undefined ? "hidden" : "visible" }}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
    >
      <div className="inline-prompt-head">
        <span className="swatch" style={{ background: `var(--agent-${prompt.slot})` }} />
        <span className="inline-prompt-name">{prompt.agentName}</span>
        {prompt.verified === true && <span className="label">verified</span>}
      </div>
      <p id={titleId} className="inline-prompt-title">
        {promptTitle(prompt)}
      </p>
      {risky !== undefined && <p className="inline-prompt-body">{risky.body}</p>}
      {hint !== undefined && <p className="inline-prompt-body">{hint}</p>}
      <div className="inline-prompt-actions">
        {permissionChoices(prompt).map((choice) => (
          <button
            key={choice.answer}
            type="button"
            className={choice.primary ? "btn xs primary" : "btn xs"}
            onClick={() => onAnswer(prompt.id, choice.answer)}
          >
            {choice.label}
          </button>
        ))}
      </div>
    </div>
  );
}
