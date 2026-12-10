import crypto from "node:crypto";

export const SESSION_COOKIE = "rr_session";

export function sessionToken(): string | null {
  const secret = process.env.SESSION_SECRET;
  const pw = process.env.APP_PASSWORD;
  if (!secret || !pw) return null;
  return crypto.createHmac("sha256", secret).update(`ok:${pw}`).digest("hex");
}

export function checkPassword(input: string): boolean {
  const pw = process.env.APP_PASSWORD;
  if (!pw) return false;
  const a = Buffer.from(input);
  const b = Buffer.from(pw);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function isCronAuthorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  return req.headers.get("authorization") === `Bearer ${secret}`;
}
