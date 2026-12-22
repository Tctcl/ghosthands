import { get } from "node:https";
import { parseVersion, type UpdateChannel } from "../../shared/updates.js";

/** Reads release version tags from GitHub for installs that are managed by a package manager. */

export const RELEASE_OWNER = "Tctcl";
export const RELEASE_REPO = "ghosthands";

export class ReleaseFetchError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "ReleaseFetchError";
    this.code = code;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Pure parser for the GitHub releases API payload. */
export function releaseVersionsFromPayload(payload: unknown, channel: UpdateChannel): string[] {
  const entries: unknown[] = Array.isArray(payload) ? payload : [payload];
  const versions: string[] = [];
  for (const entry of entries) {
    if (!isRecord(entry)) continue;
    if (entry["draft"] === true) continue;
    if (channel === "stable" && entry["prerelease"] === true) continue;
    const tag = entry["tag_name"];
    if (typeof tag !== "string") continue;
    const version = tag.trim().replace(/^v/, "");
    if (parseVersion(version) === undefined) continue;
    versions.push(version);
  }
  return versions;
}

function requestJson(url: string, userAgent: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const request = get(
      url,
      {
        headers: {
          Accept: "application/vnd.github+json",
          "User-Agent": userAgent,
          "X-GitHub-Api-Version": "2022-11-28",
        },
        timeout: 15_000,
      },
      (response) => {
        const status = response.statusCode ?? 0;
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => {
          body += chunk;
        });
        response.on("end", () => {
          if (status === 404) {
            reject(new ReleaseFetchError("NO_RELEASES", "No release has been published yet."));
            return;
          }
          if (status < 200 || status >= 300) {
            reject(new ReleaseFetchError(`HTTP_${status}`, `GitHub answered with status ${status}.`));
            return;
          }
          try {
            resolve(JSON.parse(body) as unknown);
          } catch {
            reject(new ReleaseFetchError("BAD_RELEASE_JSON", "GitHub returned an invalid response."));
          }
        });
      },
    );
    request.on("timeout", () => {
      request.destroy(new ReleaseFetchError("ETIMEDOUT", "The request to GitHub timed out."));
    });
    request.on("error", reject);
  });
}

export async function fetchGitHubReleaseVersions(channel: UpdateChannel, userAgent: string): Promise<string[]> {
  const url =
    channel === "stable"
      ? `https://api.github.com/repos/${RELEASE_OWNER}/${RELEASE_REPO}/releases/latest`
      : `https://api.github.com/repos/${RELEASE_OWNER}/${RELEASE_REPO}/releases?per_page=30`;
  const payload = await requestJson(url, userAgent);
  const versions = releaseVersionsFromPayload(payload, channel);
  if (versions.length === 0) {
    throw new ReleaseFetchError("NO_RELEASES", "No release has been published yet.");
  }
  return versions;
}
