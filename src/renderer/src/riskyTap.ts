import type { PermissionPrompt } from "../../shared/agents.js";
import { appName, type AppNames } from "../../shared/app-names.js";
import type { RiskyKind } from "../../shared/levels.js";

const MEANING: Readonly<Record<RiskyKind, string>> = {
  buy: "This looks like a button that spends money",
  delete_account: "This looks like a button that deletes an account",
  erase: "This looks like a button that erases the phone's data",
  delete_many: "This looks like a button that deletes many things at once",
  security: "This looks like a button that changes a password or security setting",
  post: "This looks like a button that posts something",
  message: "This looks like a button that sends a message",
};

const MEANING_ON_SITE: Readonly<Record<RiskyKind, string>> = { ...MEANING, erase: "This looks like a button that erases data" };

/** The question before a tap on the list of risky steps. */
export function riskyTapCopy(prompt: PermissionPrompt, names: AppNames): { readonly title: string; readonly body: string } | undefined {
  if (prompt.tap === undefined) return undefined;
  const { kind, label, app } = prompt.tap;
  if (prompt.site !== undefined) {
    return {
      title: `${prompt.agentName} wants to click "${label}"`,
      body: `${MEANING_ON_SITE[kind]}${prompt.site === "" ? "" : ` on ${prompt.site}`}. Your answer counts for this one click.`,
    };
  }
  if (prompt.desktopApp !== undefined) {
    const program = prompt.desktopApp.split(/[\\/]/).at(-1);
    return {
      title: `${prompt.agentName} wants to click "${label}"`,
      body: `${MEANING_ON_SITE[kind]} in ${program === undefined || program === "" ? "an app" : program}. Your answer counts for this one click.`,
    };
  }
  const where = app === "" ? "" : ` in ${appName(app, names)}`;
  return {
    title: `${prompt.agentName} wants to tap "${label}"`,
    body: `${MEANING[kind]}${where} on ${prompt.deviceName}. Your answer counts for this one tap.`,
  };
}

/** The question before files of this computer go to a website. */
export function uploadCopy(prompt: PermissionPrompt): { readonly title: string; readonly body: string } | undefined {
  if (prompt.files === undefined) return undefined;
  const count = prompt.files.length;
  return {
    title: `${prompt.agentName} wants to send ${count === 1 ? "a file" : `${count} files`} to ${prompt.site ?? "a website"}`,
    body: `${count === 1 ? "This file leaves" : "These files leave"} your computer: ${prompt.files.join(", ")}. Your answer counts for this one time.`,
  };
}

/** The question before an agent says OK to a dialog of a website, or enters something in one. */
export function dialogCopy(prompt: PermissionPrompt): { readonly title: string; readonly body: string } | undefined {
  if (prompt.dialog === undefined) return undefined;
  const { kind, message, text, risk } = prompt.dialog;
  const asks = kind === "beforeunload" ? "The page asks whether to leave it" : `The page asks "${message}"`;
  const why = risk === undefined ? "" : ` ${DIALOG_RISK[risk]}`;
  return {
    title: text === undefined ? `${prompt.agentName} wants to answer OK` : `${prompt.agentName} wants to enter "${text}"`,
    body: `${asks}${prompt.site === undefined || prompt.site === "" ? "" : ` on ${prompt.site}`}.${why} Your answer counts for this one dialog.`,
  };
}

const DIALOG_RISK: Readonly<Record<RiskyKind, string>> = {
  buy: "It looks like OK spends money.",
  delete_account: "It looks like OK deletes an account.",
  erase: "It looks like OK erases data.",
  delete_many: "It looks like OK deletes many things at once.",
  security: "It looks like OK changes a password or security setting.",
  post: "It looks like OK posts something.",
  message: "It looks like OK sends a message.",
};
