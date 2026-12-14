// Use Wrangler's local bindings only. No network requests to the live site.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getPlatformProxy } from "wrangler";
import app from "../worker/index.ts";
import { reserve } from "../worker/guards.ts";

const { env, dispose } = await getPlatformProxy({
  configPath: "wrangler.example.jsonc",
  persist: false,
  remoteBindings: false,
});
try {
  const url = "https://mise.invalid";
  const send = (path, method = "GET") =>
    app.request(url + path, { method }, env);
  // Allow for one minute boundary during the burst.
  let accepted = 0;
  for (let i = 0; i < 245; i++) {
    const r = await send("/api/session");
    if (r.status === 429) {
      assert.equal(r.headers.get("Retry-After"), "60");
      break;
    }
    assert.equal(r.status, 200);
    assert.notEqual((await r.json()).hosted, true);
    accepted++;
  }
  assert.ok(
    accepted >= 120 && accepted < 245,
    "expected local read throttling",
  );
  assert.equal((await send("/api/capture", "POST")).status, 503);
  console.log("Read throttling, separate write pool and disabled scans passed");

  const migration = readFileSync("migrations/0006_usage.sql", "utf8")
    .replace(/^--.*$/gm, "")
    .replaceAll("\n", " ");
  // D1 exec splits at line breaks. Preserve the trigger as a single statement.
  for (const stmt of migration.split(/;\s+(?=CREATE|INSERT INTO mise_usage)/))
    await env.DB.prepare(stmt).run();
  const ctx = {
    env,
    header() {},
    json: (body, status) => Response.json(body, { status }),
  };
  for (let i = 0; i < 10; i++) {
    const writer = "writer-" + i;
    assert.equal(await reserve(ctx, writer, 500), undefined);
    assert.equal((await reserve(ctx, writer)).status, 429);
  }
  assert.equal((await reserve(ctx, "another")).status, 429);
  console.log("Local D1 writer and shared budgets passed");
} finally {
  await dispose();
}
