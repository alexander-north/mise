import test from "node:test";
import assert from "node:assert/strict";
import { localDatabase } from "./mcp-db.fixture.ts";
import { generateKeyPairSync, sign } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import app from "../worker/index.ts";
import { guards } from "./guards.fixture.ts";
import { prepareBatch } from "../worker/batch.ts";
import { metadataPath } from "../worker/mcp-auth.ts";
import type { Recipe } from "../src/recipe.ts";

const origin = "https://mise.invalid";
const endpoint = origin + "/api/mcp";
const issuer = "https://issuer.invalid/api/auth";
const headers = {
  accept: "application/json, text/event-stream",
  "content-type": "application/json",
};
function fixture() {
  const { sqlite, DB } = localDatabase();
  const env = {
    ...guards(),
    DB,
    APP_ORIGIN: origin,
    ISSUER: issuer,
    MISE_MCP: "public",
    MCP_CLIENT_ID: "plugin",
  };
  const post = (body: unknown, extra = {}) =>
    app.request(
      endpoint,
      {
        method: "POST",
        headers: { ...headers, ...extra },
        body: JSON.stringify(body),
      },
      env,
    );
  const rpc = async (
    method: string,
    params: unknown,
    token = "",
    expected = 200,
  ) => {
    const response = await post(
      { jsonrpc: "2.0", id: 1, method, params },
      token ? { Authorization: "Bearer " + token } : {},
    );
    assert.equal(response.status, expected);
    const message = (await response.json()) as {
      result?: any;
      error?: unknown;
    };
    assert.ok(message.result, JSON.stringify(message.error));
    if (expected === 401 || expected === 403) {
      const challenge = response.headers.get("www-authenticate");
      assert.equal(challenge, message.result._meta["mcp/www_authenticate"][0]);
      assert.ok(challenge && challenge.includes(origin + metadataPath));
      assert.match(challenge, /error_description=/);
      assert.match(
        challenge,
        expected === 401
          ? /error="invalid_token"/
          : /error="insufficient_scope"/,
      );
      assert.doesNotMatch(challenge, /offline_access/);
    }
    return message.result;
  };
  const call = (name: string, args: unknown, token = "", expected = 200) =>
    rpc("tools/call", { name, arguments: args }, token, expected);
  return { env, sqlite, post, rpc, call };
}

test("MCP defaults off, rejects cross-origin and batch requests and applies limits", async () => {
  const { env, post } = fixture();
  env.MISE_MCP = "disabled";
  assert.equal((await post({})).status, 404);
  env.MISE_MCP = "public";
  assert.equal(
    (await post({}, { Origin: "https://other.invalid" })).status,
    403,
  );
  assert.equal((await post([{}, {}])).status, 400);
  assert.equal((await post({ text: "x".repeat(140000) })).status, 413);
  assert.equal((await app.request(endpoint, {}, env)).status, 405);
  Object.assign(
    env,
    guards((name) => name !== "MISE_READ"),
  );
  assert.equal((await post({})).status, 429);
});

test("an MCP client can discover, search and resize the public recipe without writes", async () => {
  const { env, call, sqlite } = fixture();
  const client = new Client({ name: "test", version: "1" });
  const transport = new StreamableHTTPClientTransport(new URL(endpoint), {
    fetch: async (input, init) =>
      app.fetch(new Request(input, init), env as any),
  });
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    assert.deepEqual(
      tools.map((t) => t.name),
      ["search_recipes", "preview_recipe"],
    );
    assert.ok(tools.every((t) => t.annotations?.readOnlyHint));
    const uri = (tools[1]._meta?.ui as { resourceUri: string }).resourceUri;
    const { contents } = await client.readResource({ uri });
    assert.equal(contents[0].mimeType, "text/html;profile=mcp-app");
    const search = await client.callTool({
      name: "search_recipes",
      arguments: { query: "tamarind" },
    });
    assert.match(JSON.stringify(search.structuredContent), /mise004/);
    const half = await call("preview_recipe", {
      id: "a791ff5f",
      multiplier: 0.5,
    });
    assert.equal(half._meta.canCopy, undefined);
    assert.equal(half.structuredContent.recipe.ingredients[0].amount, 110);
    assert.match(half._meta.card.directions[1], /110 g/);
    const resized = await call("preview_recipe", {
      id: "mise004",
      onHand: { ingredient: "noodles", amount: 115, unit: "g" },
    });
    assert.equal(resized._meta.card.amounts[0], "115 g");
    for (const args of [
      { multiplier: 101 },
      { targetYield: 2, multiplier: 2 },
      { onHand: { ingredient: "noodles", amount: 1, unit: "cup" } },
      { owner: "someone" },
    ])
      assert.ok(
        (await call("preview_recipe", { id: "mise004", ...args })).isError,
      );
    assert.equal(sqlite.prepare("SELECT used FROM mise_usage").get()?.used, 0);
  } finally {
    await client.close();
    sqlite.close();
  }
});

test("fixed and qualitative ingredients stay unchanged, ranges and steps scale together", () => {
  const recipe: Recipe = {
    title: "Test",
    schemaVersion: 1,
    yield: { amount: 2, unit: "servings", max: 4 },
    ingredients: [
      { id: "oil", amount: 2, unit: "mL", name: "Pan oil", scaling: "fixed" },
      {
        id: "salt",
        amount: "to taste",
        unit: "",
        name: "Salt",
        scaling: "linear",
      },
      { id: "egg", amount: 1, unit: "", name: "Egg", scaling: "whole" },
      {
        id: "milk",
        amount: 100,
        max: 150,
        unit: "mL",
        name: "Milk",
        scaling: "linear",
      },
    ],
    steps: [
      {
        title: "Mix",
        text: "Cook for 8 min.",
        uses: [
          { ingredient: "oil", amount: 2 },
          { ingredient: "salt", amount: "to taste" },
          { ingredient: "egg", amount: 1 },
          { ingredient: "milk", amount: 100, max: 150 },
        ],
      },
    ],
  };
  const half = prepareBatch(recipe, { targetYield: 1 });
  assert.ok(half.recipe);
  assert.deepEqual(
    half.recipe.ingredients.map((i) => i.amount),
    [2, "to taste", 0.5, 50],
  );
  assert.equal(half.recipe.yield.max, 2);
  assert.equal(half.recipe.steps[0].uses[3].max, 75);
  assert.equal(half.recipe.steps[0].uses[0].amount, 2);
  assert.equal(half.recipe.steps[0].text, "Cook for 8 min.");
  assert.match(half.warnings.join(" "), /fractional whole/);
  assert.equal(recipe.ingredients[3].amount, 100);
});

test("linked MCP requires scoped access tokens, isolates cooks and preserves published revisions", async (t) => {
  const { env, sqlite, call, rpc } = fixture();
  env.MISE_MCP = "linked";
  const { privateKey, publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });
  let checked = 0;
  const userStatus = () => Response.json({ active: true, account_type: "user" });
  const reviewerStatus = () =>
    Response.json({ active: true, account_type: "reviewer" });
  let status: () => Response = userStatus;
  t.mock.method(
    globalThis,
    "fetch",
    async (input: string, init: RequestInit) => {
      const url = String(input);
      if (
        url ===
        "https://issuer.invalid/.well-known/oauth-authorization-server/api/auth"
      ) {
        assert.equal(init.redirect, "manual");
        return Response.json({
          issuer,
          jwks_uri: issuer + "/jwks",
          delegated_status_endpoint: issuer + "/oauth2/status",
        });
      }
      if (url === issuer + "/jwks") {
        assert.equal(init.redirect, "manual");
        return Response.json({
          keys: [
            {
              ...publicKey.export({ format: "jwk" }),
              kid: "local",
              alg: "RS256",
            },
          ],
        });
      }
      assert.equal(url, issuer + "/oauth2/status");
      assert.equal(init.method, "POST");
      assert.equal(init.redirect, "manual");
      assert.equal(init.cache, "no-store");
      assert.match(new Headers(init.headers).get("authorization")!, /^Bearer /);
      assert.equal(
        String(init.body),
        new URLSearchParams({ resource: endpoint }).toString(),
      );
      checked++;
      return status();
    },
  );
  const jwt = (overrides = {}) => {
    const now = Math.floor(Date.now() / 1000);
    const data = [
      { typ: "at+jwt", alg: "RS256", kid: "local" },
      {
        iss: issuer,
        sub: "cook",
        client_id: "plugin",
        aud: endpoint,
        iat: now,
        exp: now + 60,
        jti: "test",
        scope: "recipes.read recipes.write",
        ...overrides,
      },
    ]
      .map((v) => Buffer.from(JSON.stringify(v)).toString("base64url"))
      .join(".");
    return (
      data +
      "." +
      sign("sha256", Buffer.from(data), privateKey).toString("base64url")
    );
  };
  const token = jwt(),
    other = jwt({ sub: "other" });
  assert.equal(
    ((await (await app.request(origin + metadataPath, {}, env)).json()) as any)
      .resource,
    endpoint,
  );
  assert.equal((await rpc("tools/list", {})).tools.length, 6);
  const preview = await call("preview_recipe", { id: "mise004" });
  assert.equal(preview._meta.canCopy, true);
  const copy = {
    from: "public",
    id: "mise004",
    revision: 1,
    multiplier: 2,
    title: "Dinner",
  };
  for (const bad of [
    "",
    "invalid",
    jwt({ exp: 1 }),
    jwt({ aud: origin }),
    jwt({ iss: origin }),
    jwt({ client_id: "web" }),
    jwt({ aud: [endpoint, origin] }),
    jwt({ jti: "" }),
    jwt({ sub: "" }),
    jwt({ exp: Math.floor(Date.now() / 1000) + 500 }),
    jwt({ iat: Math.floor(Date.now() / 1000) + 20 }),
    token.slice(0, -6) + "aaaaaa",
  ]) {
    const denied = await call("save_recipe_copy", copy, bad, 401);
    assert.ok(denied.isError);
    assert.match(denied._meta["mcp/www_authenticate"][0], /recipes.write/);
  }
  assert.equal(sqlite.prepare("SELECT used FROM mise_usage").get()?.used, 0);
  assert.equal(checked, 0);
  const limited = jwt({ scope: "recipes.read" });
  await call("save_recipe_copy", copy, limited, 403);
  await call("search_my_recipes", {}, limited);
  assert.equal(checked, 2);
  status = () => Response.json({ active: false });
  await call("search_my_recipes", {}, limited, 401);
  assert.equal(checked, 3);
  // A separate directory callback has its own client and still requires a live grant.
  const directory = jwt({ client_id: "directory", scope: "recipes.read" });
  const subject = "reviewer_" + "a".repeat(32);
  const reviewer = jwt({ client_id: "directory", sub: subject });
  status = userStatus;
  await call("search_my_recipes", {}, directory, 401);
  const rejectUnclassified = async (directoryId?: string) => {
    Object.assign(env, { MCP_DIRECTORY_CLIENT_ID: directoryId });
    for (const account_type of [undefined, null, "unknown"]) {
      status = () => Response.json({ active: true, account_type });
      await call("search_my_recipes", {}, limited, 401);
      await call("save_recipe_copy", copy, token, 401);
      if (directoryId) {
        await call("search_my_recipes", {}, directory, 401);
        await call("save_recipe_copy", copy, reviewer, 401);
      }
    }
    status = reviewerStatus;
    await call("search_my_recipes", {}, limited, 401);
    await call("search_my_recipes", {}, jwt({ sub: subject }), 401);
  };
  await rejectUnclassified();
  await rejectUnclassified("directory");
  status = reviewerStatus;
  await call("search_my_recipes", {}, reviewer);
  await call("search_my_recipes", {}, directory, 401);
  await call(
    "search_my_recipes",
    {},
    jwt({ client_id: "directory", sub: "reviewer_invalid" }),
    401,
  );
  status = userStatus;
  await call("save_recipe_copy", copy, reviewer, 401);
  await call("search_my_recipes", {}, directory);
  await call("search_my_recipes", {}, limited);
  await call("save_recipe_copy", copy, directory, 403);
  await call("search_my_recipes", {}, jwt({ client_id: "unregistered" }), 401);
  await call("search_my_recipes", {}, jwt({ client_id: undefined }), 401);
  for (const failure of [
    () => Response.json({ active: "true" }),
    () => Response.json({ active: true }, { status: 503 }),
    () => Response.redirect("https://wrong.invalid/"),
    () => new Response("bad"),
    () => {
      throw new Error("timeout");
    },
  ]) {
    status = failure;
    const denied = await call("save_recipe_copy", copy, token, 503);
    assert.ok(denied.isError);
    assert.equal(denied._meta, undefined);
  }
  assert.equal(sqlite.prepare("SELECT used FROM mise_usage").get()?.used, 0);
  status = userStatus;
  const saved = await call("save_recipe_copy", copy, token);
  assert.ok(saved.structuredContent, JSON.stringify(saved));
  const { id, revision, recipe } = saved.structuredContent;
  assert.equal(recipe.ingredients[0].amount, 440);
  assert.equal(revision, 1);
  assert.equal(
    (await call("search_my_recipes", {}, other)).structuredContent.cards.length,
    0,
  );
  assert.equal(
    (await call("search_my_recipes", { query: "inn" }, token)).structuredContent
      .cards[0].id,
    id,
  );
  assert.ok((await call("preview_my_recipe", { id }, other)).isError);
  assert.ok((await call("preview_recipe", { id })).isError);
  sqlite
    .prepare(
      "INSERT INTO publications(slug,recipe_id,document,revision) SELECT 'mydinner1',id,draft,revision FROM recipes WHERE id=?",
    )
    .run(id);
  const edit = { id, revision, changes: { title: "Supper" }, multiplier: 0.5 };
  assert.ok((await call("update_recipe", edit, other)).isError);
  assert.ok(
    (
      await call(
        "update_recipe",
        { id, revision, changes: { ingredients: [recipe.ingredients[0]] } },
        token,
      )
    ).isError,
  );
  const updated = await call("update_recipe", edit, token);
  assert.equal(updated.structuredContent.revision, 2);
  assert.ok((await call("update_recipe", edit, token)).isError);
  const reopened = await call("preview_my_recipe", { id }, token);
  assert.equal(reopened.structuredContent.recipe.title, "Supper");
  assert.equal(reopened.structuredContent.recipe.ingredients[0].amount, 220);
  assert.equal(
    (await call("preview_recipe", { id: "mydinner1" })).structuredContent.recipe
      .title,
    "Dinner",
  );
  sqlite.exec("UPDATE publications SET visible=0");
  assert.ok((await call("preview_recipe", { id: "mydinner1" })).isError);
  assert.ok(
    (await call("save_recipe_copy", { ...copy, id: "mydinner1" }, token))
      .isError,
  );
  status = reviewerStatus;
  const secondReviewer = jwt({
    client_id: "directory",
    sub: "reviewer_" + "b".repeat(32),
  });
  const sample = (await call("save_recipe_copy", copy, reviewer))
    .structuredContent;
  assert.equal(
    (await call("preview_my_recipe", { id: sample.id }, reviewer))
      .structuredContent.recipe.title,
    copy.title,
  );
  assert.ok((await call("preview_my_recipe", { id }, reviewer)).isError);
  assert.deepEqual(
    (await call("search_my_recipes", {}, secondReviewer)).structuredContent
      .cards,
    [],
  );
  assert.ok(
    (await call("preview_my_recipe", { id: sample.id }, secondReviewer)).isError,
  );
  assert.ok(
    (await call("update_recipe", { ...edit, id: sample.id }, secondReviewer))
      .isError,
  );
  status = userStatus;
  assert.ok((await call("preview_my_recipe", { id: sample.id }, token)).isError);
  Object.assign(
    env,
    guards((name) => name !== "MISE_ACCOUNT"),
  );
  assert.ok((await call("save_recipe_copy", copy, token)).isError);
  Object.assign(env, guards());
  sqlite.exec("UPDATE mise_usage SET used=5000");
  assert.ok((await call("save_recipe_copy", copy, token)).isError);
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM recipes").get()?.n, 2);
  sqlite.close();
});

test("linked mode requires a dedicated client and pins discovery before using the token", async (t) => {
  const { env, post, call } = fixture();
  env.MISE_MCP = "linked";
  const original = env.ISSUER;
  env.ISSUER = origin + "/api/auth";
  assert.equal((await post({})).status, 404);
  env.ISSUER = original;
  Object.assign(env, { CLIENT_ID: env.MCP_CLIENT_ID });
  assert.equal((await post({})).status, 404);
  Object.assign(env, { CLIENT_ID: "website" });
  for (const id of ["website", "plugin", " "]) {
    Object.assign(env, { MCP_DIRECTORY_CLIENT_ID: id });
    assert.equal((await post({})).status, 404);
  }
  Object.assign(env, { MCP_DIRECTORY_CLIENT_ID: undefined });
  env.ISSUER = "https://other.invalid/api/auth";
  const requests: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    requests.push(String(url));
    return Response.json({
      issuer: env.ISSUER,
      jwks_uri: env.ISSUER + "/jwks",
      delegated_status_endpoint: "https://wrong.invalid/status",
    });
  });
  await call("search_my_recipes", {}, "test", 503);
  assert.deepEqual(requests, [
    "https://other.invalid/.well-known/oauth-authorization-server/api/auth",
  ]);
});
