import { NextResponse, type NextRequest } from "next/server";
import { isCloudOnlyRoute, isLocalFirstMode } from "@/lib/runtime-profile";

import {
  updateSession,
} from "@/lib/supabase/proxy";

export async function proxy(
  request: NextRequest,
) {
  if (isLocalFirstMode()) {
    if (isCloudOnlyRoute(request.nextUrl.pathname)) {
      return NextResponse.redirect(new URL("/local-first", request.url));
    }
    return NextResponse.next();
  }
  return updateSession(request);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
