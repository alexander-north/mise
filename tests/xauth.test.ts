import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes, sign } from "node:crypto";
import test from "node:test";
import app from "../worker/index.ts";
import { createAuthClient } from "../worker/xauth/index.ts";
import { createCookieCodec, sessionCookie } from "../worker/xauth/cookies.ts";
import { guards } from "./guards.fixture.ts";
import { localDatabase } from "./mcp-db.fixture.ts";

const origin = "https://mise.invalid";
const issuer = "https://issuer.invalid/api/auth";
const env = {
  APP_ORIGIN: origin,
  ISSUER: issuer,
  CLIENT_ID: "website",
  CLIENT_SECRET: "fixture",
  SESSION_SECRET: randomBytes(32).toString("base64url"),
};
const denied = [
  { sub: "reviewer_" + "a".repeat(32) },
  { sub: "reviewer_" },
  { sub: "reviewer_malformed" },
  { sub: "" },
  { sub: "  " },
  { sub: "a".repeat(256) },
  { sub: undefined },
  { sub: 42 },
  { sub: "cook", iss: issuer + "/other" },
];

test("existing website cookies require a normal subject and the configured issuer", async (t) => {
  const { DB, sqlite } = localDatabase();
  t.after(() => sqlite.close());
  const bindings = { ...env, ...guards(), DB };
  const codec = createCookieCodec(env.SESSION_SECRET, [
    origin,
    issuer,
    env.CLIENT_ID,
  ]);
  for (const { sub, iss = issuer } of denied) {
    const sealed = await codec.seal(sessionCookie, {
      issuer: iss,
      sub,
      expiresAt: Math.floor(Date.now() / 1000) + 300,
    });
    const headers = { cookie: sessionCookie + "=" + sealed, origin };
    const request = (path: string, method = "GET") =>
      app.request(origin + "/api/" + path, { headers, method }, bindings);
    const session = await request("session");
    assert.equal(session.status, 200);
    assert.equal((await session.json<{ signedIn: boolean }>()).signedIn, false);
    assert.equal((await request("drafts")).status, 401);
    assert.equal((await request("drafts/new", "PUT")).status, 401);
    assert.equal((await request("hearted")).status, 401);
  }
});

test("website ID tokens are checked before approval and session issuance", async () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });
  const key = {
    ...publicKey.export({ format: "jwk" }),
    kid: "test",
    alg: "RS256",
  };
  const encode = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  const approved: string[] = [];
  let idToken: string;
  const client = createAuthClient(env, {
    authorizeSession: async ({ sub }) => {
      approved.push(sub);
      return true;
    },
    fetch: async (input) => {
      switch (String(input)) {
        case issuer + "/.well-known/openid-configuration":
          return Response.json({
            issuer,
            authorization_endpoint: issuer + "/authorize",
            token_endpoint: issuer + "/token",
            jwks_uri: issuer + "/jwks",
          });
        case issuer + "/token":
          return Response.json({
            access_token: "test",
            token_type: "Bearer",
            id_token: idToken,
          });
        case issuer + "/jwks":
          return Response.json({ keys: [key] });
        default:
          throw new Error("Unexpected discovery or token request");
      }
    },
  });
  async function callback(identity: object) {
    const start = await client.handle(new Request(origin + "/auth/login"));
    assert.equal(start?.status, 303);
    const params = new URL(start.headers.get("location")!).searchParams;
    const now = Math.floor(Date.now() / 1000);
    const claims = {
      iss: issuer,
      aud: env.CLIENT_ID,
      iat: now,
      exp: now + 300,
      nonce: params.get("nonce"),
      ...identity,
    };
    const data = encode({ alg: key.alg, kid: key.kid }) + "." + encode(claims);
    idToken =
      data +
      "." +
      sign("sha256", Buffer.from(data), privateKey).toString("base64url");
    const url = new URL("/auth/callback", origin);
    url.searchParams.set("code", "synthetic");
    url.searchParams.set("state", params.get("state")!);
    const cookie = start.headers.getSetCookie()[0].split(";")[0];
    const response = await client.handle(
      new Request(url, { headers: { cookie } }),
    );
    assert.ok(response);
    return response;
  }
  for (const identity of denied) {
    const response = await callback(identity);
    assert.equal(response.status, 400);
    assert.ok(
      !response.headers
        .getSetCookie()
        .some((c) => c.startsWith(sessionCookie + "=")),
    );
    assert.deepEqual(approved, []);
  }
  const sub = "cook_reviewer_example";
  const normal = await callback({ sub });
  assert.equal(normal.status, 303);
  assert.deepEqual(approved, [sub]);
  const cookie = normal.headers
    .getSetCookie()
    .find((c) => c.startsWith(sessionCookie + "="));
  assert.ok(cookie);
  const session = await client.getSession(
    new Request(origin, { headers: { cookie: cookie.split(";")[0] } }),
  );
  assert.equal(session?.sub, sub);
});
