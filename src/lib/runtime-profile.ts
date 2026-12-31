/** Explicit build-time preview. Never infer local mode from a failing network,
 * missing credentials, or a user-controlled route/query parameter. */
export function isLocalFirstMode(): boolean {
  return process.env.NEXT_PUBLIC_SABAHLOT_RUNTIME === "local-first" || isCloudflarePreviewMode();
}

export function isCloudflarePreviewMode(): boolean {
  return process.env.NEXT_PUBLIC_SABAHLOT_RUNTIME === "cloudflare-preview";
}

/** Cloud-only surfaces unavailable until the replacement auth/API is proven. */
export function isCloudOnlyRoute(pathname: string): boolean {
  return ["/auth", "/admin", "/listing-partners", "/listings"].some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/** Defense in depth for any unconverted legacy client/server call site. */
export function assertLegacyCloudAvailable(): void {
  if (isLocalFirstMode()) {
    throw new Error("Cloud services are disabled in Local-First preview.");
  }
}
