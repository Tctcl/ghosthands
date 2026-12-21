/** Checks done before a request reaches the MCP server. */

export interface RequestHead {
  readonly host: string | undefined;
  readonly origin: string | undefined;
  readonly authorization: string | undefined;
}

export type GuardResult =
  | { readonly ok: true; readonly token: string }
  | { readonly ok: false; readonly status: 401 | 403; readonly message: string };

/**
 * Only local MCP clients get in:
 * - the Host header must name this server on loopback (stops DNS rebinding),
 * - there must be no Origin header (browsers send one, MCP clients don't),
 * - a bearer token must be present (checked against the agent list by the caller).
 */
export function guardRequest(head: RequestHead, port: number): GuardResult {
  const allowedHosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  if (head.host === undefined || !allowedHosts.includes(head.host.toLowerCase())) {
    return { ok: false, status: 403, message: "Ghosthands only accepts requests to 127.0.0.1 or localhost." };
  }
  if (head.origin !== undefined) {
    return { ok: false, status: 403, message: "Requests from web pages are not allowed." };
  }
  const match = /^Bearer\s+(\S+)$/i.exec(head.authorization ?? "");
  const token = match?.[1];
  if (token === undefined) {
    return { ok: false, status: 401, message: "Missing agent token. Add this agent in Ghosthands and use its token." };
  }
  return { ok: true, token };
}
