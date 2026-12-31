import { useMemo, useState } from "react";
import { diffLines } from "../../../../shared/line-diff.js";
import { parseScope, scopeLabel } from "../../../../shared/scope.js";
import type { HelperVersion, WrittenHelper } from "../../../../shared/written-helpers.js";
import { ConfirmButton } from "./ConfirmButton";
import type { Run } from "./run";

function Code({ version }: { readonly version: HelperVersion }) {
  return (
    <pre className="code helper-code" tabIndex={0} aria-label={`Code of ${version.name}`}>
      {version.code}
    </pre>
  );
}

const SIGNS = { same: " ", added: "+", removed: "-" } as const;
const LINES_AROUND = 3;

/** What an agent changed since the version the user allowed. Unchanged parts are folded, but one click away. */
function Changes({ before, after }: { readonly before: HelperVersion; readonly after: HelperVersion }) {
  const [all, setAll] = useState(false);
  const lines = useMemo(() => diffLines(before.code, after.code), [before.code, after.code]);
  const added = lines.filter(({ kind }) => kind === "added").length;
  const removed = lines.filter(({ kind }) => kind === "removed").length;
  const near = useMemo(() => {
    const shown = new Set<number>();
    lines.forEach(({ kind }, index) => {
      if (kind === "same") return;
      for (let line = index - LINES_AROUND; line <= index + LINES_AROUND; line++) shown.add(line);
    });
    return shown;
  }, [lines]);
  const other = [
    ...(before.name === after.name ? [] : ["its name"]),
    ...(before.about === after.about ? [] : ["what it says it does"]),
    ...(JSON.stringify(before.pictures) === JSON.stringify(after.pictures) ? [] : ["the pictures it gets"]),
  ];
  return (
    <>
      <p className="small">
        Changed since the version you allowed: {added} {added === 1 ? "line" : "lines"} added, {removed} removed
        {other.length === 0 ? "" : `, and ${other.join(" and ")}`}.
      </p>
      <pre className="code helper-code" tabIndex={0} aria-label={`Changes in ${after.name}`}>
        {lines.map(({ kind, text }, index) => {
          if (!all && !near.has(index)) {
            return index === 0 || near.has(index - 1) ? (
              <span key={index} className="diff-gap">
                {"  unchanged lines\n"}
              </span>
            ) : null;
          }
          return (
            <span key={index} data-diff={kind}>
              {`${SIGNS[kind]} ${text}\n`}
            </span>
          );
        })}
      </pre>
      <div className="confirm-actions">
        <button type="button" className="btn sm" onClick={() => setAll(!all)}>
          {all ? "Show only the changes" : "Show all of the code"}
        </button>
      </div>
    </>
  );
}

function Details({ version }: { readonly version: HelperVersion }) {
  const pictures = version.pictures.length;
  const scope = version.scope ?? (version.package === undefined ? undefined : `android:${version.package}`);
  const parsed = scope === undefined ? undefined : parseScope(scope);
  return (
    <div className="adapter-details small">
      <dl>
        <div>
          <dt>What it says it does</dt>
          <dd>{version.about}</dd>
        </div>
        <div>
          <dt>Written by</dt>
          <dd>
            {version.madeBy}, {version.date}
          </dd>
        </div>
        <div>
          <dt>Works on</dt>
          <dd>
            {parsed === undefined ? (scope ?? "one app") : `${scopeLabel(parsed)} (${scope})`}
          </dd>
        </div>
        <div>
          <dt>Code</dt>
          <dd>{version.code.trimEnd().split("\n").length} lines</dd>
        </div>
        <div>
          <dt>Gets</dt>
          <dd>
            The text this app or site shows{pictures === 0 ? "" : pictures === 1 ? ", and one small picture of a part of the screen" : `, and ${pictures} small pictures of parts of the screen`}
          </dd>
        </div>
      </dl>
    </div>
  );
}

/** The helper agents wrote for one app, website or program. The user sees the whole code, or every change, before it may run. */
export function HelperSection({ helper, run }: { readonly helper: WrittenHelper; readonly run: Run }) {
  const { allowed, waiting } = helper;
  const fallback = helper.package === undefined ? undefined : `android:${helper.package}`;
  const scope = helper.scope ?? fallback;
  const choice = (hash: string) => (helper.scope !== undefined ? { scope: helper.scope, hash } : { package: helper.package ?? "", hash });
  return (
    <section className="settings-card" aria-label="Helper">
      <div>
        <h3 className="label">Helper: {(waiting ?? allowed)?.name}</h3>
        <p className="small muted">
          {waiting === undefined
            ? allowed?.allowedBy === "yolo"
              ? "Allowed by YOLO. "
              : "Allowed. "
            : allowed === undefined
              ? "Waits for your OK. "
              : "A changed version waits for your OK. The one you allowed keeps working. "}
          {scope === undefined ? "" : `Only works on ${scopeLabel(parseScope(scope) ?? scope)}. `}
          Helpers run locked away: no internet, no files, no other apps or websites. Their steps use the agent's own permissions, and
          Pause stops them. A helper can still read the screen wrongly or act on the wrong thing, so only allow code you understand or
          an agent you trust.
        </p>
      </div>
      {waiting !== undefined && (
        <>
          <Details version={waiting} />
          {allowed === undefined ? <Code version={waiting} /> : <Changes before={allowed} after={waiting} />}
          <div className="confirm-actions">
            <button
              type="button"
              className="btn primary"
              onClick={() => void run(() => window.ghosthands.allowHelper(choice(waiting.hash)), `${waiting.name} may run now.`)}
            >
              Allow this version
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => void run(() => window.ghosthands.removeHelper(choice(waiting.hash)), "Declined and deleted.")}
            >
              Decline
            </button>
          </div>
        </>
      )}
      {allowed !== undefined && (
        <>
          {waiting === undefined && <Details version={allowed} />}
          <details className="helper-code-details">
            <summary className="small">{waiting === undefined ? "Show the code" : "Show the version you allowed"}</summary>
            <Code version={allowed} />
          </details>
          <div className="confirm-actions">
            <ConfirmButton
              label="Remove"
              confirm="Remove this helper"
              onConfirm={() => void run(() => window.ghosthands.removeHelper(choice(allowed.hash)), "Removed.")}
            />
          </div>
        </>
      )}
    </section>
  );
}
