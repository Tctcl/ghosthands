import type { PermissionPrompt } from "../../shared/agents.js";
import { appName, type AppNames } from "../../shared/app-names.js";

const MEANING = {
  buy: "This looks like a button that spends money",
  delete_account: "This looks like a button that deletes an account",
  erase: "This looks like a button that erases the phone's data",
} as const;

const MEANING_ON_SITE = { ...MEANING, erase: "This looks like a button that erases data" } as const;

/** The question before a tap that spends money or deletes something for good. */
export function riskyTapCopy(prompt: PermissionPrompt, names: AppNames): { readonly title: string; readonly body: string } | undefined {
  if (prompt.tap === undefined) return undefined;
  const { kind, label, app } = prompt.tap;
  if (prompt.site !== undefined) {
    return {
      title: `${prompt.agentName} wants to click "${label}"`,
      body: `${MEANING_ON_SITE[kind]}${prompt.site === "" ? "" : ` on ${prompt.site}`}. Your answer counts for this one click.`,
    };
  }
  const where = app === "" ? "" : ` in ${appName(app, names)}`;
  return {
    title: `${prompt.agentName} wants to tap "${label}"`,
    body: `${MEANING[kind]}${where} on ${prompt.deviceName}. Your answer counts for this one tap.`,
  };
}
