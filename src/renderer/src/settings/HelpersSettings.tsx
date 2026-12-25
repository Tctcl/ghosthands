import { useCallback, useEffect, useState } from "react";
import type { HelperChoiceResult, HelperVersion, WrittenHelper } from "../../../shared/written-helpers.js";

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function Code({ version }: { readonly version: HelperVersion }) {
  return (
    <pre className="code helper-code" tabIndex={0} aria-label={`Code of ${version.name}`}>
      {version.code}
    </pre>
  );
}

function Details({ version }: { readonly version: HelperVersion }) {
  const pictures = version.pictures.length;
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
          <dt>Code</dt>
          <dd>{version.code.trimEnd().split("\n").length} lines. Scroll to see all of it.</dd>
        </div>
        <div>
          <dt>Gets</dt>
          <dd>
            The text this app shows{pictures === 0 ? "" : pictures === 1 ? ", and one small picture of a part of the screen" : `, and ${pictures} small pictures of parts of the screen`}
          </dd>
        </div>
      </dl>
    </div>
  );
}

/** Helpers agents wrote. The user sees the whole code before it may run. */
export function HelpersSettings() {
  const [helpers, setHelpers] = useState<readonly WrittenHelper[]>();
  const [removing, setRemoving] = useState<string>();
  const [error, setError] = useState<string>();
  const [message, setMessage] = useState<string>();

  const load = useCallback(
    () =>
      window.ghosthands.listWrittenHelpers().then(setHelpers, (cause: unknown) => {
        setError(errorText(cause));
      }),
    [],
  );
  useEffect(() => {
    void load();
    return window.ghosthands.onAgentsEvent((event) => {
      if (event.kind === "helpers") void load();
    });
  }, [load]);

  const run = async (work: () => Promise<HelperChoiceResult>, done: string): Promise<void> => {
    setMessage(undefined);
    setRemoving(undefined);
    try {
      const result = await work();
      setError(result.ok ? undefined : result.error);
      if (result.ok) setMessage(done);
    } catch (cause) {
      setError(errorText(cause));
    }
    await load();
  };

  return (
    <section className="settings-section" aria-label="Helpers">
      <div className="settings-card">
        <p className="small muted">
          Agents can write small programs that read one app for them and suggest taps. They run locked away: no internet, no files,
          no other apps. Their taps use the agent's own permissions, and Pause stops them. A helper can still read the app wrongly or
          tap the wrong thing in it, so only allow code you understand or an agent you trust. Every change needs your OK again.
        </p>
      </div>

      {error !== undefined && (
        <p className="small error" role="alert">
          {error}
        </p>
      )}
      {message !== undefined && (
        <p className="small muted" role="status">
          {message}
        </p>
      )}
      {helpers?.length === 0 && <p className="small muted">No helpers yet. Ask an agent to write one for an app you use often.</p>}

      {helpers?.map(({ package: packageName, allowed, waiting }) => (
        <article key={packageName} className="settings-card">
          <div className="settings-card-head">
            <div>
              <strong>{(waiting ?? allowed)?.name}</strong>
              <div className="small muted">
                {packageName}. {waiting === undefined ? "Allowed." : allowed === undefined ? "Waits for your OK." : "A changed version waits for your OK. The one you allowed keeps working."}
              </div>
            </div>
          </div>
          {waiting !== undefined && (
            <>
              <Details version={waiting} />
              <Code version={waiting} />
              <div className="confirm-actions">
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => void run(() => window.ghosthands.allowHelper({ package: packageName, hash: waiting.hash }), `${waiting.name} may run now.`)}
                >
                  Allow this version
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => void run(() => window.ghosthands.removeHelper({ package: packageName, hash: waiting.hash }), "Declined and deleted.")}
                >
                  Decline
                </button>
              </div>
            </>
          )}
          {allowed !== undefined && (
            <>
              {waiting === undefined && <Details version={allowed} />}
              <details>
                <summary className="small">{waiting === undefined ? "Show the code" : "Show the version you allowed"}</summary>
                <Code version={allowed} />
              </details>
              <div className="confirm-actions">
                {removing === packageName ? (
                  <>
                    <button
                      type="button"
                      className="btn danger"
                      onClick={() => void run(() => window.ghosthands.removeHelper({ package: packageName, hash: allowed.hash }), "Removed.")}
                    >
                      Remove this helper
                    </button>
                    <button type="button" className="btn" onClick={() => setRemoving(undefined)}>
                      Keep
                    </button>
                  </>
                ) : (
                  <button type="button" className="btn" onClick={() => setRemoving(packageName)}>
                    Remove
                  </button>
                )}
              </div>
            </>
          )}
        </article>
      ))}
    </section>
  );
}
