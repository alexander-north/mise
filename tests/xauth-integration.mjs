// Optional integration test using XAuth's actual Worker and disposable fixture.
// Supply a trusted XAuth source checkout with its dependencies already installed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import * as oauth from "oauth4webapi";
import { readdirSync, readFileSync } from "node:fs";
import { build } from "esbuild";
import { Miniflare, Response as LocalResponse } from "miniflare";

async function cookbook(t, bindings, send) {
  const local = JSON.parse(readFileSync("wrangler.example.jsonc", "utf8"));
  const { outputFiles } = await build({
    entryPoints: ["worker/index.ts"],
    platform: "browser",
    bundle: true,
    write: false,
    format: "esm",
    target: "es2023",
  });
  const env = { DB: { type: "d1", id: "cookbook" } };
  for (const [name, value] of Object.entries(bindings))
    env[name] = { type: "text", value };
  for (const { name, namespace_id, simple } of local.ratelimits)
    env[name] = { type: "rate-limit", namespace: namespace_id, simple };
  const mise = new Miniflare({
    cf: false,
    workers: [
      {
        config: {
          name: "mise",
          compatibilityDate: local.compatibility_date,
          env,
          manifest: {
            mainModule: "worker.mjs",
            modules: {
              "worker.mjs": { type: "esm", contents: outputFiles[0].text },
            },
          },
        },
        dev: {
          outboundService: {
            type: "fetcher",
            handler: async (req) => {
              const response = await send(req.url, {
                method: req.method,
                headers: Object.fromEntries(req.headers),
                body: req.body ? await req.text() : undefined,
              });
              return new LocalResponse(await response.arrayBuffer(), {
                status: response.status,
                headers: Object.fromEntries(response.headers),
              });
            },
          },
        },
      },
    ],
  });
  t.after(() => mise.dispose());
  const db = await mise.getD1Database("DB");
  for (const name of readdirSync("migrations").sort()) {
    const sql = readFileSync("migrations/" + name, "utf8").replace(
      /^--.*$/gm,
      "",
    );
    const statements = sql
      .split(
        /;\s*(?=CREATE |ALTER |UPDATE |INSERT INTO mise_usage|INSERT INTO public_authors|$)/,
      )
      .filter((s) => s.trim());
    await db.batch(statements.map((s) => db.prepare(s)));
  }
  return (path, init = {}) =>
    mise.dispatchFetch(bindings.APP_ORIGIN + path, {
      ...init,
      redirect: "manual",
    });
}

test("XAuth → Mise: website identity, stepped consent, token rotation and withdrawal", async (t) => {
  const root = process.env.XAUTH_CHECKOUT;
  assert.ok(root, "Set XAUTH_CHECKOUT to a trusted local x-auth checkout.");
  const load = (path) => import(pathToFileURL(resolve(root, path)).href);
  const { fixture, env, ORIGIN } = await load("test/fixture.mjs");
  const { default: issuer } = await load("src/index.ts");
  const { grantAccess } = await load("src/admission.ts");
  const { db, user, headers, endpoint } = await fixture(t);

  const config = { ...env, DB: db, ADMIN_USER_ID: user.id };
  const origin = "https://cookbook.example.com";
  const redirect = "https://client.example.org/connect";
  const resource = origin + "/api/mcp";
  const read = "recipes.read",
    both = "recipes.read recipes.write";
  const send = (url, init) => {
    const request = new Request(new URL(url, ORIGIN), init);
    assert.equal(new URL(request.url).origin, ORIGIN);
    return issuer.fetch(request, config);
  };
  const admin = async (fields) => {
    const response = await send("/admin", {
      method: "POST",
      headers,
      body: new URLSearchParams(fields),
    });
    assert.equal(response.status, 200);
    return response.json();
  };
  await db.prepare("UPDATE user SET emailVerified=1").run();
  const site = await admin({
    action: "create",
    name: "Website",
    origin,
    model: "private",
  });
  await grantAccess(db, site.client_id, user.id);
  config.DELEGATED_APIS = [
    {
      name: "Cookbook",
      websiteClientId: site.client_id,
      resource,
      permissions: {
        "recipes.read": "Read recipes",
        "recipes.write": "Save private drafts",
      },
    },
  ];
  const client = await admin({
    action: "delegate",
    name: "Test Assistant",
    resource,
    redirect,
    scope: both,
    method: "none",
    offline: "1",
  });
  const bindings = {
    APP_ORIGIN: origin,
    ISSUER: endpoint,
    CLIENT_ID: site.client_id,
    CLIENT_SECRET: site.client_secret,
    SESSION_SECRET: randomBytes(32).toString("base64url"),
    MISE_MCP: "linked",
    MCP_CLIENT_ID: client.client_id,
  };
  // In-process routing only. No network or deployed credentials.
  const request = await cookbook(t, bindings, send);
  const discovery = await request(
    "/.well-known/oauth-protected-resource/api/mcp",
  );
  assert.equal(discovery.status, 200);
  assert.deepEqual(await discovery.json(), {
    resource,
    authorization_servers: [endpoint],
    scopes_supported: both.split(" "),
  });
  const metadata = await (
    await send("/.well-known/oauth-authorization-server/api/auth")
  ).json();

  async function approve(url) {
    const start = await send(url, { headers });
    const location = new URL(start.headers.get("location"), ORIGIN);
    assert.equal(location.pathname, "/consent");
    const html = await (await send(location, { headers })).text();
    const proof = html.match(/data-proof="([^"]+)"/)?.[1];
    assert.ok(proof);
    const approval = await send(endpoint + "/oauth2/consent", {
      method: "POST",
      headers: {
        ...headers,
        "Content-Type": "application/json",
        "X-Auth-Consent": proof,
      },
      body: JSON.stringify({
        accept: true,
        oauth_query: location.search.slice(1),
      }),
    });
    assert.equal(approval.status, 200);
    return new URL((await approval.json()).url);
  }
  const login = await request("/auth/login");
  const callback = await approve(login.headers.get("location"));
  assert.equal(callback.origin, origin);
  const signed = await request(callback.pathname + callback.search, {
    headers: { cookie: login.headers.get("set-cookie").split(";")[0] },
  });
  assert.equal(signed.status, 303);
  const cookie = signed.headers
    .getSetCookie()
    .map((v) => v.split(";")[0])
    .join("; ");
  const web = (path) => request(path, { headers: { cookie } });
  const exchange = async (fields) => {
    const response = await send(metadata.token_endpoint, {
      method: "POST",
      body: new URLSearchParams({
        ...fields,
        client_id: client.client_id,
        resource,
      }),
    });
    assert.equal(response.status, 200);
    const tokens = await response.json();
    assert.ok(tokens.access_token && tokens.refresh_token);
    return tokens;
  };
  async function connect(scopes) {
    const verifier = oauth.generateRandomCodeVerifier();
    const state = oauth.generateRandomState();
    const params = new URLSearchParams({
      client_id: client.client_id,
      resource,
      redirect_uri: redirect,
      scope: scopes + " offline_access",
      state,
      response_type: "code",
      code_challenge: await oauth.calculatePKCECodeChallenge(verifier),
      code_challenge_method: "S256",
    });
    const url = await approve(metadata.authorization_endpoint + "?" + params);
    assert.equal(url.origin + url.pathname, redirect);
    assert.equal(url.searchParams.get("iss"), endpoint);
    assert.equal(url.searchParams.get("state"), state);
    return exchange({
      grant_type: "authorization_code",
      code: url.searchParams.get("code"),
      code_verifier: verifier,
      redirect_uri: redirect,
    });
  }
  const call = async (tokens, name, args = {}, expected = 200) => {
    const response = await request("/api/mcp", {
      method: "POST",
      headers: {
        accept: "application/json, text/event-stream",
        "content-type": "application/json",
        ...(tokens
          ? { authorization: "Bearer " + tokens.access_token }
          : { cookie }),
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: args },
      }),
    });
    assert.equal(response.status, expected, name);
    const { result } = await response.json();
    assert.equal(!!result.isError, expected !== 200);
    if (expected === 401 || expected === 403) {
      assert.equal(
        response.headers.get("www-authenticate"),
        result._meta["mcp/www_authenticate"][0],
      );
      assert.ok(
        response.headers
          .get("www-authenticate")
          .includes(origin + "/.well-known/oauth-protected-resource/api/mcp"),
      );
    }
    return result.structuredContent;
  };
  await call(null, "search_my_recipes", {}, 401);
  const hits = await call(null, "search_recipes", { query: "tamarind" });
  assert.ok(hits.cards.some((card) => card.slug === "mise004"));
  const scaled = await call(null, "preview_recipe", {
    id: "mise004",
    onHand: { ingredient: "noodles", amount: 115, unit: "g" },
  });
  assert.equal(scaled.recipe.ingredients[0].amount, 115);
  assert.equal(scaled.recipe.ingredients[2].amount.toFixed(2), "70.57");
  assert.equal(
    (await call(null, "preview_recipe", { id: "mise004" })).recipe
      .ingredients[0].amount,
    220,
  );
  const limited = await connect(read);
  assert.deepEqual((await call(limited, "search_my_recipes")).cards, []);
  const copy = {
    id: "mise004",
    from: "public",
    revision: 1,
    multiplier: 0.5,
    title: "Review noodles",
  };
  await call(limited, "save_recipe_copy", copy, 403);
  const full = await connect(both);
  await call(limited, "search_my_recipes", {}, 401);
  const saved = await call(full, "save_recipe_copy", copy);
  const mine = await call(full, "search_my_recipes", {
    query: "Review noodles",
  });
  assert.deepEqual(
    mine.cards.map((card) => card.id),
    [saved.id],
  );
  const doubled = await call(full, "preview_my_recipe", {
    id: saved.id,
    multiplier: 2,
  });
  assert.equal(doubled.recipe.ingredients[0].amount, 220);
  const open = async () => (await web("/api/drafts/" + saved.id)).json();
  assert.equal((await open()).draft.ingredients[0].amount, 110);
  const renewed = await exchange({
    grant_type: "refresh_token",
    refresh_token: full.refresh_token,
  });
  assert.ok(renewed.refresh_token !== full.refresh_token);
  await call(full, "search_my_recipes", {}, 401);
  const edit = {
    id: saved.id,
    revision: saved.revision,
    changes: { title: "Review supper" },
  };
  await call(renewed, "update_recipe", edit);
  assert.equal((await open()).draft.title, "Review supper");
  assert.equal((await open()).draft.ingredients[0].amount, 110);
  const publicPreview = await call(null, "preview_recipe", { id: "mise004" });
  assert.equal(publicPreview.recipe.ingredients[0].amount, 220);
  const webEdit = await request("/api/drafts/" + saved.id, {
    method: "PUT",
    headers: {
      cookie,
      Origin: origin,
      "content-type": "application/json",
      "If-Match": "2",
    },
    body: JSON.stringify({ ...saved.recipe, title: "Edited on the website" }),
  });
  assert.equal(webEdit.status, 200);
  const reopened = await call(renewed, "preview_my_recipe", { id: saved.id });
  assert.equal(reopened.recipe.title, "Edited on the website");
  assert.equal(reopened.revision, 3);
  const { session, connections } = await (
    await send("/account/connections", {
      headers: { ...headers, "X-XAuth": "1" },
    })
  ).json();
  const withdrawal = await send("/account/connections", {
    method: "POST",
    headers: { ...headers, "X-XAuth": "1", "content-type": "application/json" },
    body: JSON.stringify({ session, id: connections[0].id }),
  });
  assert.equal(withdrawal.status, 204);
  await call(renewed, "save_recipe_copy", copy, 401);
  await call(renewed, "search_my_recipes", {}, 401);
  assert.equal((await open()).revision, 3);
  assert.equal((await (await web("/api/drafts")).json()).length, 1);
});
