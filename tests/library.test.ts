import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { randomBytes } from "node:crypto";
import { guards } from "./guards.fixture.ts";
import app from "../worker/index.ts";
import { createCookieCodec, sessionCookie } from "../worker/xauth/cookies.ts";

type Card = { slug: string; title: string; hearts: number };
test("search is literal and hearted recipes stay private to each reader", async () => {
  const sqlite = new DatabaseSync(":memory:");
  for (const name of readdirSync("migrations").sort())
    sqlite.exec(readFileSync("migrations/" + name, "utf8"));
  const DB = {
    prepare: (sql: string) => ({
      bind: (...args: SQLInputValue[]) => ({
        run: () => ({ meta: sqlite.prepare(sql).run(...args) }),
        all: () => ({ results: sqlite.prepare(sql).all(...args) }),
        first: (name?: string) => {
          const row = sqlite.prepare(sql).get(...args);
          return name ? row?.[name] : row;
        },
      }),
    }),
  } as unknown as D1Database;
  const origin = "https://example.invalid";
  const env = {
    ...guards(),
    DB,
    APP_ORIGIN: origin,
    ISSUER: "https://issuer.invalid/test",
    CLIENT_ID: "fixture",
    CLIENT_SECRET: "demo",
    SESSION_SECRET: randomBytes(32).toString("base64url"),
  };
  const codec = createCookieCodec(env.SESSION_SECRET, [
    origin,
    env.ISSUER,
    env.CLIENT_ID,
  ]);
  const get = async (user: string, path: string, host = origin) =>
    app.request(
      host + "/api/" + path,
      {
        headers: user
          ? {
              cookie:
                sessionCookie +
                "=" +
                (await codec.seal(sessionCookie, {
                  issuer: env.ISSUER,
                  sub: user,
                  expiresAt: Math.floor(Date.now() / 1000) + 500,
                })),
            }
          : {},
      },
      env,
    );
  const list = async (user: string, path: string) => {
    const res = await get(user, path);
    assert.equal(res.status, 200);
    return ((await res.json()) as { cards: Card[] }).cards;
  };
  const titles = async (user: string, path: string) =>
    (await list(user, path)).map((c) => c.title).sort();
  const owner = (user: string) => JSON.stringify([env.ISSUER, user]);
  const recipe = (id: string, title: string, visible?: 0 | 1, live = title) => {
    const doc = (title: string) =>
      JSON.stringify({ title, description: "About " + title, steps: [] });
    sqlite
      .prepare("INSERT INTO recipes(id,owner_id,draft) VALUES(?,?,?)")
      .run(id, owner("cook"), doc(title));
    if (visible !== undefined)
      sqlite
        .prepare(
          "INSERT INTO publications(slug,recipe_id,document,revision,visible) VALUES(?,?,?,1,?)",
        )
        .run("p-" + id, id, doc(live), visible);
  };
  recipe("plain", "Plum cake", 1);
  recipe("percent", "100% rye_bread", 1);
  recipe("draft", "Secret plum draft");
  recipe("hidden", "Hidden plum tart", 0);
  recipe("edited", "Plum renamed privately", 1, "Pear pie");
  const search = (q: string) =>
    titles("", "library?q=" + encodeURIComponent(q));
  assert.deepEqual(await search("PLUM"), ["Plum cake"]);
  assert.deepEqual(await search("%"), ["100% rye_bread"]);
  assert.deepEqual(await search("_"), ["100% rye_bread"]);
  assert.deepEqual(await search("\\"), []);
  assert.deepEqual(await search("' OR 1=1 --"), []);
  assert.deepEqual(await search("renamed privately"), []);
  assert.deepEqual(await search("tamarind"), ["Caramelized Pad Thai"]);
  // Longer than the 50 bytes D1 accepts in a LIKE pattern.
  assert.deepEqual(await search("x".repeat(80)), []);
  assert.equal((await get("", "library?q=" + "x".repeat(81))).status, 400);

  const heart = (user: string, key: string) =>
    sqlite
      .prepare("INSERT INTO hearts(recipe_key,reader) VALUES(?,?)")
      .run(key, owner(user));
  for (const key of ["plain", "draft", "hidden", "edited", "mise004"])
    heart("ann", key);
  heart("bea", "percent");
  heart("bea", "plain");
  assert.equal((await get("", "hearted")).status, 401);
  assert.equal(
    (await get("ann", "hearted", "https://other.invalid")).status,
    401,
  );
  assert.deepEqual(await titles("ann", "hearted"), [
    "Caramelized Pad Thai",
    "Pear pie",
    "Plum cake",
  ]);
  assert.deepEqual(await titles("bea", "hearted"), [
    "100% rye_bread",
    "Plum cake",
  ]);
  assert.deepEqual(await titles("cook", "hearted"), []);
  assert.deepEqual(await titles("ann", "hearted?q=plum"), ["Plum cake"]);
  const body = await (await get("ann", "hearted")).text();
  assert.doesNotMatch(body, /issuer|bea|reader|Secret|Hidden|renamed/);
  assert.equal(
    (await list("ann", "hearted")).find((c) => c.title === "Plum cake")?.hearts,
    2,
  );
  sqlite.exec("UPDATE publications SET visible=0 WHERE recipe_id='plain'");
  assert.deepEqual(await titles("bea", "hearted"), ["100% rye_bread"]);
  sqlite.close();
});
