import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { SESSION_COOKIE, sessionToken } from "@/lib/auth";

const PUBLIC = [/^\/login/, /^\/api\/login/, /^\/api\/logout/, /^\/api\/cron\//];

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC.some((r) => r.test(pathname))) return NextResponse.next();
  const token = sessionToken();
  const ok = token !== null && req.cookies.get(SESSION_COOKIE)?.value === token;
  if (ok) return NextResponse.next();
  if (pathname.startsWith("/api/")) {
    return NextResponse.json(
      { error: token === null ? "Login not configured: set APP_PASSWORD and SESSION_SECRET" : "Not logged in" },
      { status: 401 },
    );
  }
  return NextResponse.redirect(new URL("/login", req.url));
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
