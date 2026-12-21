import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/** The app token: "gh_" plus 32 random bytes, base64url. */
export function generateToken(): string {
  return `gh_${randomBytes(32).toString("base64url")}`;
}

/** Compares two tokens in constant time by hashing both to a fixed length first. */
export function tokensEqual(a: string, b: string): boolean {
  if (a.length === 0 || b.length === 0) return false;
  const left = createHash("sha256").update(a, "utf8").digest();
  const right = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(left, right);
}
