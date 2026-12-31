/** Build a static Pages preview in a separate temporary tree. The legacy app,
 * dynamic cloud routes and all .env files in the working copy remain untouched.
 * Usage: node scripts/ai/build-local-first-pages.mjs /absolute/new/output-dir
 * This never deploys, accesses accounts or runs remote database commands. */
import { cp, mkdtemp, mkdir, readdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
if (!process.argv[2]) throw new Error("Specify a new output directory.");
const destination = resolve(process.argv[2]);
await mkdir(destination, { recursive: false }); // never overwrite existing files
const stage = await mkdtemp(join(dirname(root), ".sabahlot-local-first-"));
let success = false;
try {
  for (const file of ["src", "public", "package.json", "package-lock.json", "tsconfig.json", "postcss.config.mjs", "eslint.config.mjs"]) {
    await cp(join(root, file), join(stage, file), { recursive: true });
  }
  await symlink(join(root, "node_modules"), join(stage, "node_modules"), "dir");
  // Only static routes and the explicitly unavailable notice are exported.
  // The ordinary app remains intact; these removals only affect the temp copy.
  const disabled = ["auth", "admin", "listing-partners", "listings"];
  for (const route of disabled) await rm(join(stage, "src/app", route), { recursive: true, force: true });
  await rm(join(stage, "src/proxy.ts"));
  // The manifest is a pure metadata function. Static export requires an explicit route mode.
  const manifest = join(stage, "src/app/manifest.ts");
  await writeFile(manifest, (await readFile(manifest, "utf8")) + `\nexport const dynamic = "force-static";\n`);
  await writeFile(join(stage, "next.config.ts"), `import type { NextConfig } from "next";\nconst config: NextConfig = { output: "export", trailingSlash: true, images: { unoptimized: true }, turbopack: { root: ${JSON.stringify(dirname(root))} } };\nexport default config;\n`);
  const env = { ...process.env, NEXT_TELEMETRY_DISABLED: "1" };
  // No external service config, Supabase keys, or lead connector in the preview.
  for (const key of Object.keys(env)) if (key.startsWith("NEXT_PUBLIC_") || key.startsWith("SUPABASE_")) delete env[key];
  const profile = process.argv[3] ?? "local-first";
  if (!["local-first", "cloudflare-preview"].includes(profile)) throw new Error("Invalid preview profile.");
  env.NEXT_PUBLIC_SABAHLOT_RUNTIME = profile;
  const build = spawnSync(process.execPath, [join(root, "node_modules/next/dist/bin/next"), "build"], { cwd: stage, env, stdio: "inherit" });
  if (build.status !== 0) throw new Error(`Static export failed (exit ${build.status}).`);
  const out = join(stage, "out");
  await stat(join(out, "index.html"));
  await stat(join(out, "local-first/index.html"));
  for (const route of disabled) {
    // Both direct entry and trailing-slash route return a clear unavailable notice.
    await mkdir(join(out, route), { recursive: true });
    await writeFile(join(out, route, "index.html"), `<!doctype html><html lang="ms"><meta charset="utf-8"><title>SabahLot Local-First</title><h1>Perkhidmatan awan belum tersedia</h1><p><a href="/local-first/">Maklumat / Return to preview</a></p></html>`);
  }
  const redirects = disabled.flatMap(route => [`/${route} /local-first/ 302`, `/${route}/* /local-first/ 302`]);
  await writeFile(join(out,"_redirects"), redirects.join("\n") + "\n");
  // Pages otherwise invokes Functions on static assets too. Restrict invocation
  // to the preview API, and disable it entirely for the pure local profile.
  await writeFile(join(out,"_routes.json"), JSON.stringify({version:1,include:["/api/v1/*"],exclude:profile==="local-first"?["/*"]:[]},null,2)+"\n");
  // Local-first cold-start foundation: only trusted, static, same-origin files.
  // Never prefetch tiles or cache authenticated / dynamic responses.
  const shell = ["/", "/local-first/", "/manual-beta/", "/ar-stakeout/"];
  const assets = ["/manifest.webmanifest", "/favicon.ico", "/icon-192.png", "/icon-512.png", "/sabahlot-icon-192.svg", "/sabahlot-icon-512.svg"];
  async function collectAssets(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) await collectAssets(path);
      else if (entry.isFile() && !entry.name.endsWith(".map")) assets.push("/" + relative(out, path).replaceAll("\\", "/"));
    }
  }
  await collectAssets(join(out, "_next/static"));
  await collectAssets(join(out, "keyplan"));
  assets.sort();
  const hash = createHash("sha256");
  for (const url of [...shell, ...assets]) {
    const filename = url.endsWith("/") ? url + "index.html" : url;
    hash.update(url).update(await readFile(join(out, filename.slice(1))));
  }
  const cacheId = "sabahlot-local-first-shell-" + hash.digest("hex").slice(0, 16);
  await writeFile(join(out, "sw.js"), `/* Generated static Local-First preview worker. No user-data or cross-origin cache. */
const CACHE = ${JSON.stringify(cacheId)};
const SHELL = new Set(${JSON.stringify(shell)});
const ASSETS = new Set(${JSON.stringify(assets)});
self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll([...SHELL, ...ASSETS])));
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith("sabahlot-local-first-shell-") && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || url.search) return;
  if (ASSETS.has(url.pathname)) {
    event.respondWith(caches.open(CACHE).then(async cache => (await cache.match(url.pathname)) || fetch(request)));
    return;
  }
  const route = url.pathname.endsWith("/") ? url.pathname : url.pathname + "/";
  if (request.mode === "navigate" && SHELL.has(route)) {
    event.respondWith(fetch(request).catch(async () => (await (await caches.open(CACHE)).match(route)) || Response.error()));
  }
});
`);
  // This output includes no account pages or privileged API. Reject oversized assets for Pages Free.
  let files = 0, bytes = 0;
  async function check(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) await check(path);
      else if (entry.isFile()) {
        const size = (await stat(path)).size;
        if (size > 25 * 1024 * 1024) throw new Error(`Pages Free file limit exceeded: ${entry.name}`);
        files += 1; bytes += size;
      } else throw new Error(`Unexpected non-file artifact: ${entry.name}`);
    }
  }
  await check(out);
  if (files > 20000) throw new Error("Pages Free 20,000-file limit exceeded.");
  await cp(out, destination, { recursive: true });
  success = true;
  console.log(`Pages ${profile} artifact: ${files} files, ${bytes} bytes, no deploy.`);
} finally {
  await rm(stage, { recursive: true, force: true });
  if (!success) await rm(destination, { recursive: true, force: true });
}
