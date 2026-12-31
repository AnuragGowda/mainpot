import { createServerClient, DEFAULT_COOKIE_OPTIONS } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isSupabaseConfigured } from "./lib/supabase";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const sessionCookie = /^sb-.+-auth-token(\.\d+)?$/;

/** A page load or the browser's keep-session ping, not a prefetch, API call or client-side fetch. */
function isPageVisit(request: NextRequest) {
  const purpose = `${request.headers.get("sec-purpose")} ${request.headers.get("purpose")}`;
  return !request.nextUrl.pathname.startsWith("/api/")
    && Boolean(request.headers.get("accept")?.includes("text/html"))
    && !purpose.includes("prefetch");
}

/**
 * Refreshes the Supabase auth session cookie on every matching request.
 * Returns the (possibly modified) response. When Supabase is unconfigured,
 * the request passes through unchanged.
 */
export async function updateSession(request: NextRequest) {
  if (!isSupabaseConfigured || !supabaseUrl || !supabaseAnonKey) {
    return NextResponse.next({ request });
  }

  let response = NextResponse.next({ request });
  let rewritten = false;

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        rewritten = true;
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, value === ""
            ? { ...options, maxAge: 0, expires: new Date(0) }
            : options)
        );
      },
    },
  });

  const { data } = await supabase.auth.getUser();
  const account = Boolean(data.user && !data.user.is_anonymous);
  const { pathname } = request.nextUrl;
  // "/" is one address with two pages: the prerendered landing, and a signed-in person's home.
  const home = account && pathname === "/";
  if (home || (!account && pathname === "/home")) {
    const url = request.nextUrl.clone();
    url.pathname = home ? "/home" : "/";
    const next = home ? NextResponse.rewrite(url, { request }) : NextResponse.redirect(url);
    response.cookies.getAll().forEach((cookie) => next.cookies.set(cookie));
    response = next;
  }
  // The browser client renews the session with document.cookie, which Safari
  // keeps for only seven days. Sending it from the server restores its life.
  // Only a verified, unchanged session: a signed-out one is never revived.
  if (data.user && !rewritten && isPageVisit(request)) {
    request.cookies.getAll()
      .filter(({ name, value }) => sessionCookie.test(name) && value)
      .forEach(({ name, value }) => response.cookies.set(name, value, DEFAULT_COOKIE_OPTIONS));
  }
  // A prerendered page is otherwise publicly cacheable, session and all.
  if (home || response.cookies.getAll().some(({ name }) => sessionCookie.test(name))) {
    response.headers.set("Cache-Control", "private, no-store");
  }
  return response;
}

export async function proxy(request: NextRequest) {
  return await updateSession(request);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|css|js|woff|woff2|ttf|otf|eot)).*)",
  ],
};
