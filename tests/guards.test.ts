import test from "node:test";
import assert from "node:assert/strict";
import app from "../worker/index.ts";
import { guards } from "./guards.fixture.ts";
import { capacity } from "../worker/capture.ts";
import { readFileSync } from "node:fs";
import { checkConfig } from "../scripts/check-config.ts";
const origin = "https://mise.invalid";
test("OpenAI challenge is exact plain text on the configured origin only", async () => {
  const path = "/.well-known/openai-apps-challenge";
  const token = "opaque.test-challenge";
  const env = { APP_ORIGIN: origin, OPENAI_APPS_CHALLENGE: token };
  const config = JSON.parse(readFileSync("wrangler.example.jsonc", "utf8"));
  Object.assign(config.vars, env);
  checkConfig(config);
  config.assets.run_worker_first = ["/api/*", "/auth/*"];
  assert.throws(() => checkConfig(config), /challenge/);
  const response = await app.request(origin + path, {}, env);
  assert.match(response.headers.get("content-type")!, /^text\/plain/);
  assert.equal(await response.text(), token);
  for (const changed of [
    { APP_ORIGIN: "https://other.invalid" },
    { OPENAI_APPS_CHALLENGE: undefined },
    { OPENAI_APPS_CHALLENGE: token + "\n" },
  ]) {
    assert.equal(
      (await app.request(origin + path, {}, { ...env, ...changed })).status,
      404,
    );
  }
});
const request = (
  path: string,
  method: string,
  bindings: Partial<ReturnType<typeof guards>>,
) =>
  app.request(
    origin + path,
    {
      method,
      headers: {
        "cf-connecting-ip": "192.0.2.1",
        "x-forwarded-for": "203.0.113.1",
      },
    },
    bindings,
  );
test("throttles before auth and database access and limits each pool separately", async () => {
  for (const [path, method, pool] of [
    ["/auth/login", "GET", "MISE_AUTH"],
    ["/auth/callback", "GET", "MISE_AUTH"],
    ["/auth/logout", "POST", "MISE_AUTH"],
    ["/api/session", "HEAD", "MISE_READ"],
    ["/api/library", "GET", "MISE_READ"],
    ["/api/info/r/example", "PUT", "MISE_WRITE"],
    ["/api/drafts/new", "PUT", "MISE_WRITE"],
    ["/api/profile", "PUT", "MISE_WRITE"],
    ["/api/drafts/example", "DELETE", "MISE_WRITE"],
  ]) {
    const seen: string[] = [];
    const response = await request(
      path,
      method,
      guards((name, key) => {
        seen.push(name + ":" + key);
        return false;
      }),
    );
    assert.deepEqual(seen, [pool + ":mise:v1:192.0.2.1"]);
    assert.equal(response.status, 429);
    assert.equal(response.headers.get("Retry-After"), "60");
    const busy = await request(
      path,
      method,
      guards((name, key) => name !== "MISE_TOTAL" || key !== "mise:v1:" + pool),
    );
    assert.equal(busy.status, 429);
  }
});
test("missing or failing limits stop work, scans stay off even with old keys", async () => {
  assert.equal((await request("/api/library", "GET", {})).status, 503);
  assert.equal(
    (
      await request(
        "/api/library",
        "GET",
        guards(() => {
          throw Error("offline");
        }),
      )
    ).status,
    503,
  );
  assert.equal(
    capacity({
      VISION_PROVIDER: "openai",
      VISION_API_KEY: "fixture",
      VISION_IMPORT_LIMIT: "99",
    }),
    0,
  );
  const disabled = await request("/api/capture", "POST", guards());
  assert.equal(disabled.status, 503);
  assert.match(await disabled.text(), /disabled/);
});
test("deployment requires Mise protections and refuses enabled scans", () => {
  const config = JSON.parse(readFileSync("wrangler.example.jsonc", "utf8"));
  checkConfig(config);
  checkConfig({ ...config, limits: undefined });
  for (const changes of [
    { limits: {} },
    { limits: { cpu_ms: 31 } },
    { vars: { MISE_SCANS: "enabled" } },
    { ratelimits: [] },
    { workers_dev: true },
    { observability: { enabled: false } },
  ]) {
    assert.throws(() => checkConfig({ ...config, ...changes }));
  }
});

test("linked plugin discovery reaches the Worker before the SPA", () => {
  const config = JSON.parse(readFileSync("wrangler.example.jsonc", "utf8"));
  config.vars.MISE_MCP = "linked";
  checkConfig(config);
  config.assets.run_worker_first = ["/api/*", "/auth/*"];
  assert.throws(() => checkConfig(config), /MISE_MCP/);
  config.vars.MISE_MCP = "public";
  checkConfig(config);
  config.vars.MISE_MCP = "unknown";
  assert.throws(() => checkConfig(config), /MISE_MCP/);
});
