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

function alwaysLabel(prompt: PermissionPrompt): string {
  if (prompt.desktopApp !== undefined) {
    if (prompt.desktopApp === "") {
      return prompt.capability === "view" ? "Always allow seeing the open apps" : "Always allow controlling the open apps";
    }
    return "Always allow for this app";
  }
  return prompt.site === undefined ? "Always allow on this phone" : prompt.site === "" ? "Always allow browsers" : "Always allow on this site";
}

function allowLabel(prompt: PermissionPrompt): string {
  if (prompt.tap === undefined) return "Allow this time";
  return prompt.site === undefined && prompt.desktopApp === undefined ? "Allow this tap" : "Allow this click";
}

/** The buttons a permission prompt offers. Always-allow is only offered for prompts that don't need a click every time. */
export function permissionChoices(prompt: PermissionPrompt): readonly PermissionChoice[] {
  if (prompt.needsUserClick === true) {
    return [
      { answer: "allow", label: allowLabel(prompt), primary: true },
      { answer: "deny", label: "Deny", primary: false },
    ];
  }
  return [
    { answer: "allow", label: "Allow until I quit", primary: true },
    { answer: "always", label: alwaysLabel(prompt), primary: false },
    ...(lightHint(prompt) === undefined ? [] : [{ answer: "yolo_light", label: "Only ask before risky steps", primary: false } as const]),
    { answer: "deny", label: "Deny", primary: false },
  ];
}
