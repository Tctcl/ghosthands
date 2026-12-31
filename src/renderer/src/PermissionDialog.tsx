import { useEffect, useRef } from "react";
import { placeOf } from "../../shared/addresses.js";
import type { PermissionAnswer, PermissionPrompt } from "../../shared/agents.js";
import { isOwnBrowser } from "../../shared/browsers.js";
import { lightHint, permissionChoices } from "./permissionChoices";
import { dialogCopy, riskyTapCopy, uploadCopy } from "./riskyTap";
import { useAppNames } from "./useAppNames";

/** Asks the user before an agent sees or controls a device. Deny has focus, so Enter never grants by accident. */
export function PermissionDialog({
  prompt,
  onAnswer,
}: {
  prompt: PermissionPrompt;
  onAnswer: (answer: PermissionAnswer) => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Tab") return;
      const items = Array.from(dialog.querySelectorAll<HTMLElement>("button:not(:disabled)"));
      const first = items[0];
      const last = items[items.length - 1];
      if (first === undefined || last === undefined) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    dialog.addEventListener("keydown", onKeyDown);
    return () => dialog.removeEventListener("keydown", onKeyDown);
  }, []);
  const hint = lightHint(prompt);
  const names = useAppNames(prompt.tap === undefined ? [] : [prompt.tap.app]);
  const { title, body } =
    riskyTapCopy(prompt, names) ??
    dialogCopy(prompt) ??
    uploadCopy(prompt) ??
    (prompt.needsUserClick === true
      ? {
          title: `${prompt.agentName} needs your click: ${prompt.requestTitle ?? "an action"}`,
          body: "This action needs a click from you every time. Ghosthands never remembers it, and the agent waits for your answer.",
        }
      : promptCopy(prompt));
  return (
    <div className={prompt.tap === undefined ? "dialog-backdrop" : `dialog-backdrop beside ${prompt.tap.high ? "low" : "high"}`} role="presentation">
      <div ref={dialogRef} className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="permission-title">
        <div className="dialog-agent">
          <span className="swatch" style={{ background: `var(--agent-${prompt.slot})` }} />
          <span className="label">{prompt.agentName}</span>
          {prompt.verified === true && <span className="chip label">verified</span>}
        </div>
        <h2 id="permission-title" className="heading">
          {title}
        </h2>
        <p className="body">{body}</p>
        {prompt.needsUserClick !== true && (
          <p className="small muted">Always allow remembers this {prompt.site === undefined && prompt.desktopApp === undefined ? "on this phone " : ""}until you revoke it in Settings under Agents and permissions.</p>
        )}
        {hint !== undefined && <p className="small muted">{hint}</p>}
        <div className="dialog-actions">
          {permissionChoices(prompt).map((choice) => (
            <button
              key={choice.answer}
              type="button"
              className={choice.primary ? "button primary" : "button"}
              autoFocus={choice.answer === "deny"}
              onClick={() => onAnswer(choice.answer)}
            >
              {choice.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function promptCopy(prompt: PermissionPrompt): { readonly title: string; readonly body: string } {
  if (prompt.desktopApp !== undefined) {
    const use = prompt.capability === "view" ? "see" : "control";
    if (prompt.desktopApp === "") {
      return {
        title: `${prompt.agentName} wants to ${use} apps on this computer`,
        body: "It is asked again for each app, and sees the titles of your open windows. It can't use terminals, password managers, browsers, apps that run as administrator or Ghosthands. It stops as soon as you move the mouse or type. Allow lasts until Ghosthands quits.",
      };
    }
    return {
      title: `${prompt.agentName} wants to ${use} ${prompt.desktopApp.split(/[\\/]/).at(-1) ?? prompt.desktopApp}`,
      body: `${use === "see" ? "It can read everything in this app's windows." : "It can click and type everywhere in this app with your mouse and keyboard, and do what you can do there."} The program is ${prompt.desktopApp}. Allow lasts until Ghosthands quits.`,
    };
  }
  if (prompt.site !== undefined) {
    const verb = prompt.capability === "view" ? "see" : "use";
    if (prompt.session !== undefined && isOwnBrowser(prompt.session)) {
      const name = `your own ${prompt.session === "edge" ? "Edge" : prompt.session === "firefox" ? "Firefox" : "Chrome"}`;
      return {
        title: prompt.site === "" ? `${prompt.agentName} wants to use a tab in ${name}` : `${prompt.agentName} wants to ${verb} ${prompt.site} in ${name}`,
        body: `You are signed in there, so it can do what you can do on that website. It only gets tabs you hand over or that it opens itself. ${prompt.site === "" ? "It is asked again for each website. " : ""}Allow lasts until Ghosthands quits. You'll see its cursor in the tab the whole time.`,
      };
    }
    if (prompt.site === "" && prompt.session !== undefined) {
      return {
        title: `${prompt.agentName} wants to use the saved session "${prompt.session}"`,
        body: "This browser keeps its sign-ins and history when it closes. It is separate from your own browser, and is created if there is none with this name yet. It is asked again for each website. Allow lasts until Ghosthands quits. You'll see the page and its cursor the whole time.",
      };
    }
    return prompt.site === ""
      ? {
          title: `${prompt.agentName} wants to ${verb} browsers that Ghosthands starts`,
          body: "They start empty, with nobody signed in, and are separate from your own browser. It is asked again for each website. Allow lasts until Ghosthands quits. You'll see the page and its cursor the whole time.",
        }
      : {
          title: `${prompt.agentName} wants to ${verb} ${prompt.site}`,
          body: `${prompt.session === undefined ? "In a browser that Ghosthands started." : `In the saved session "${prompt.session}", where you may be signed in.`} It can ${verb === "see" ? "read" : "read, click and type on"} this website.${placeOf(prompt.site.replace(/:\d+$/, "")) === "home-network" ? " The address is in your own network, such as a router or another device at home." : ""} Allow lasts until Ghosthands quits.`,
        };
  }
  switch (prompt.capability) {
    case "view":
      return {
        title: `${prompt.agentName} wants to see the screen of ${prompt.deviceName}`,
        body: "It can take screenshots and read what's on the screen. Allow lasts until Ghosthands quits.",
      };
    case "control":
      return {
        title: `${prompt.agentName} wants to control ${prompt.deviceName}`,
        body: "It can tap, swipe, type and open apps. Allow lasts until Ghosthands quits. You'll see its cursor the whole time, and the Pause button stops every agent.",
      };
    case "front_camera":
    case "back_camera":
      return {
        title: `${prompt.agentName} wants to use the ${prompt.capability === "front_camera" ? "front" : "back"} camera of ${prompt.deviceName}`,
        body: "It can start a camera stream from the phone. Allow lasts until Ghosthands quits. You'll see a live badge while the camera is in use, and the Pause button stops every agent.",
      };
    case "mic":
      return {
        title: `${prompt.agentName} wants to use the microphone of ${prompt.deviceName}`,
        body: "It can record audio from the phone's microphone. Allow lasts until Ghosthands quits. You'll see a live badge while the microphone is in use, and the Pause button stops every agent.",
      };
    case "device_audio":
      return {
        title: `${prompt.agentName} wants to listen to audio from ${prompt.deviceName}`,
        body: "It can record the phone's audio. Apps such as Spotify go quiet on the phone while it listens. Allow lasts until Ghosthands quits. You'll see a live badge while audio is in use, and the Pause button stops every agent.",
      };
    case "clipboard":
      return {
        title: `${prompt.agentName} wants to use the clipboard of ${prompt.deviceName}`,
        body: "It can read and change the phone's clipboard, never your PC's. Allow lasts until Ghosthands quits.",
      };
    case "notifications":
      return {
        title: `${prompt.agentName} wants to read the notifications of ${prompt.deviceName}`,
        body: "It can read all notifications on this phone, including messages and login codes. Allow lasts until Ghosthands quits.",
      };
    case "files":
      return {
        title: `${prompt.agentName} wants to use files on ${prompt.deviceName}`,
        body: "It can read files in this phone's shared storage, such as photos and downloads, and copy files to it. Copies on this PC stay in the Ghosthands folder in Downloads. Allow lasts until Ghosthands quits.",
      };
    case "rescue":
      return {
        title: `${prompt.agentName} wants to use the rescue tools on ${prompt.deviceName}`,
        body: "It can identify phones in fastboot, prepare an emulator twin, rehearse steps and read folders. Pairing a phone and copying files still need your click every time.",
      };
    case "admin":
      return {
        title: `${prompt.agentName} wants to change tokens or permissions`,
        body: "Token and permission changes need a click from you every time and are never remembered.",
      };
  }
}
