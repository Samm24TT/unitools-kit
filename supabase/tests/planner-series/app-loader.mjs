// Loads the application's real server code, from any copy of its `src` folder.
// Only Next.js request plumbing and sign-in are replaced: the code gets the
// client in `globalThis.seriesTestClient` instead of one made from cookies.
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL, URL } from "node:url";

const stub = (code) => ({
  url: `data:text/javascript,${encodeURIComponent(code)}`,
  shortCircuit: true,
});
registerHooks({
  resolve(specifier, context, next) {
    const root = context.parentURL?.match(/^file:.*\/src\//)?.[0];
    if (!root) return next(specifier, context);
    if (specifier === "server-only") return stub("");
    if (specifier === "next/cache")
      return stub("export const revalidatePath = () => {};");
    if (specifier.endsWith("supabase/server"))
      return stub(
        "export const createServerSupabaseClient = async () => globalThis.seriesTestClient;",
      );
    const url = specifier.startsWith("@/")
      ? new URL(specifier.slice(2), root)
      : specifier.startsWith(".")
        ? new URL(specifier, context.parentURL)
        : null;
    if (!url) return next(specifier, context);
    const path = fileURLToPath(url);
    const file = existsSync(`${path}.ts`) ? `${path}.ts` : path;
    return { url: pathToFileURL(file).href, shortCircuit: true };
  },
});

export async function loadApplication(source) {
  const load = (path) => import(new URL(path, pathToFileURL(`${source}/`)).href);
  return {
    ...(await load("src/app/planner/actions.ts")),
    ...(await load("src/lib/task-data.ts")),
  };
}
