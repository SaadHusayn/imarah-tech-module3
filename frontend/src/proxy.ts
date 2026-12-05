import { NextResponse, type NextRequest } from "next/server";

const SESSION_COOKIE = "imarah_m3_session";

/**
 * Cheap first gate: no session cookie → straight to /login. The API still checks the
 * cookie on every request; an expired one makes the client redirect to /login too.
 */
export function proxy(request: NextRequest) {
  if (request.cookies.has(SESSION_COOKIE)) return NextResponse.next();
  const url = new URL("/login", request.url);
  url.searchParams.set("next", request.nextUrl.pathname + request.nextUrl.search);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/dashboard/:path*", "/alerts/:path*", "/settings/:path*"],
};
