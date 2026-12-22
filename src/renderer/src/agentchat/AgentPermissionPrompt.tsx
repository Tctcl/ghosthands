import { useId } from "react";
import type { AcpPermissionRequest } from "../../../shared/acp.js";
import {
  permissionActions,
  permissionDetailText,
  permissionHeadline,
  permissionMeta,
} from "./permissions";
import { slotColor } from "./task";
import "./agentchat.css";

function WarningIcon() {
  return (
    <svg className="agentchat-warn-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M12 4.5l8.5 15h-17z" />
      <path d="M12 10v4.5M12 17.5v.2" />
    </svg>
  );
}

/** A permission request for one of the agent's own PC tools, with the adb-guard warning variant. */
export function AgentPermissionPrompt({
  request,
  onRespond,
}: {
  request: AcpPermissionRequest;
  onRespond: (requestId: string, optionId?: string) => void;
}) {
  const titleId = useId();
  const detailId = useId();
  const guard = request.bypassesGhosthands;
  const actions = permissionActions(request);
  const detail = permissionDetailText(request);
  const headline = permissionHeadline(request);
  const meta = permissionMeta(request);

  const respond = (optionId: string | undefined): void => {
    onRespond(request.requestId, optionId);
  };

  return (
    <section
      className="agentchat-permission"
      data-variant={guard ? "guard" : "normal"}
      role="alertdialog"
      aria-labelledby={titleId}
      {...(detail === undefined ? {} : { "aria-describedby": detailId })}
    >
      <div className="agentchat-permission-head">
        {guard ? (
          <WarningIcon />
        ) : (
          <span
            className="agentchat-permission-dot"
            style={{ background: slotColor(request.slot) }}
            aria-hidden="true"
          />
        )}
        <h3 id={titleId} className="agentchat-permission-title">
          {headline}
        </h3>
      </div>
      <p className="label agentchat-permission-meta">{meta}</p>
      {detail !== undefined && (
        <pre id={detailId} className="code agentchat-permission-detail">
          {detail}
        </pre>
      )}
      {!guard && <p className="hint agentchat-permission-note">No always-allow by default.</p>}
      <div className="agentchat-permission-actions">
        {guard ? (
          <>
            <button
              type="button"
              className="btn primary"
              autoFocus
              onClick={() => respond(actions.deny?.optionId)}
            >
              Block
            </button>
            {actions.allowOnce !== undefined && (
              <button
                type="button"
                className="btn agentchat-allow-danger"
                onClick={() => respond(actions.allowOnce?.optionId)}
              >
                Allow once
              </button>
            )}
          </>
        ) : (
          <>
            {actions.allowOnce !== undefined && (
              <button
                type="button"
                className="btn primary"
                onClick={() => respond(actions.allowOnce?.optionId)}
              >
                Allow once
              </button>
            )}
            <button
              type="button"
              className="btn"
              autoFocus
              onClick={() => respond(actions.deny?.optionId)}
            >
              Deny
            </button>
          </>
        )}
      </div>
    </section>
  );
}
