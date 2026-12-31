import { handlePreviewApi } from "../../../cloudflare/src/preview-api";
import type { PreviewEnv } from "../../../cloudflare/src/preview-auth";

// No Pages deployment or D1 binding exists until the owner authorizes isolated
// DEV provisioning. Runtime defaults disabled; do not attach production data.
export function onRequest(context: { request: Request; env: PreviewEnv }): Promise<Response> {
  return handlePreviewApi(context.request, context.env);
}
