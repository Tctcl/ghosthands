import type { PermissionAnswer, PermissionPrompt } from "../../shared/agents.js";

export interface PermissionChoice {
  readonly answer: PermissionAnswer;
  readonly label: string;
  readonly primary: boolean;
}

/** What the last choice changes, and for whom. */
export function lightHint(prompt: PermissionPrompt): string | undefined {
  if (prompt.needsUserClick === true || prompt.capability === "admin" || prompt.capability === "rescue") return undefined;
  const who = prompt.verified === true ? prompt.agentName : "every agent with the shared token";
  return `Only ask before risky steps sets ${who} to YOLO light. It still asks before paying, deleting an account, posting or messaging.`;
}

/** The buttons a permission prompt offers. Always-allow is only offered for prompts that don't need a click every time. */
export function permissionChoices(prompt: PermissionPrompt): readonly PermissionChoice[] {
  if (prompt.needsUserClick === true) {
    return [
      { answer: "allow", label: prompt.tap === undefined ? "Allow this time" : prompt.site === undefined ? "Allow this tap" : "Allow this click", primary: true },
      { answer: "deny", label: "Deny", primary: false },
    ];
  }
  return [
    { answer: "allow", label: "Allow until I quit", primary: true },
    { answer: "always", label: prompt.site === undefined ? "Always allow on this phone" : prompt.site === "" ? "Always allow browsers" : "Always allow on this site", primary: false },
    ...(lightHint(prompt) === undefined ? [] : [{ answer: "yolo_light", label: "Only ask before risky steps", primary: false } as const]),
    { answer: "deny", label: "Deny", primary: false },
  ];
}
