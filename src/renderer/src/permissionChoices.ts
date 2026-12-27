import type { PermissionAnswer, PermissionPrompt } from "../../shared/agents.js";

export interface PermissionChoice {
  readonly answer: PermissionAnswer;
  readonly label: string;
  readonly primary: boolean;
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
    { answer: "deny", label: "Deny", primary: false },
  ];
}
