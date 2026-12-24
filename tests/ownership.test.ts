import test from "node:test";
import { guards } from "./guards.fixture.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { randomBytes } from "node:crypto";
import app from "../worker/index.ts";
import { createCookieCodec, sessionCookie } from "../worker/xauth/cookies.ts";
import { readRecipe } from "../src/import.ts";
const sample = readFileSync("src/example.json", "utf8");
test(
  "isolated owner writes, private revisions and explicit publication",
  async () => {
    const sqlite = new DatabaseSync(":memory:");
    sqlite.exec(
      readFileSync("migrations/0001_recipes.sql", "utf8") +
        readFileSync("migrations/0002_library.sql", "utf8") +
        readFileSync("migrations/0003_authors.sql", "utf8") +
        readFileSync("migrations/0004_visibility.sql", "utf8") +
        readFileSync("migrations/0005_imports.sql", "utf8") +
        readFileSync("migrations/0006_usage.sql", "utf8") +
        readFileSync("examples/demo.sql", "utf8"),
    );
    const DB = {
      batch: async (ops: { run: () => unknown }[]) => {
        sqlite.exec("BEGIN");
        try {
          const results = ops.map((op) => op.run());
          sqlite.exec("COMMIT");
          return results;
        } catch (e) {
          sqlite.exec("ROLLBACK");
          throw e;
        }
      },
      prepare: (sql: string) => ({
        bind: (...args: SQLInputValue[]) => {
          const stmt = sqlite.prepare(sql);
          return {
            run: () => ({ meta: stmt.run(...args) }),
            all: () => ({ results: stmt.all(...args) }),
            first: (name: string) => {
              const row = stmt.get(...args);
              return name ? row?.[name] : row;
            },
          };
        },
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
    async function req(
      user: string,
      path: string,
      method = "GET",
      body?: string,
      version = 1,
      from = origin,
      update = false,
    ) {
      const cookie = user
        ? sessionCookie +
          "=" +
          (await codec.seal(sessionCookie, {
            issuer: env.ISSUER,
            sub: user,
            expiresAt: Math.floor(Date.now() / 1000) + 500,
          }))
        : "";
      return app.request(
        origin + "/api/" + path,
        {
          headers: {
            cookie,
            origin: from,
            "Content-Type": "application/json",
            "If-Match": String(version),
            "X-Mise-Update": update ? "1" : "0",
          },
          method,
          body,
        },
        env,
      );
    }
    for (const slug of ["junemiso1", "junepear2", "nicobean3"]) {
      const parsed = readRecipe(await (await req("", "public/" + slug)).text());
      assert.ok(parsed.ok);
      assert.deepEqual(parsed.warnings, []);
    }
    const authorPage = async (id: string) =>
      (await (await req("", "library?author=" + id)).json()) as {
        cards: { title: string; authorId: string }[];
      };
    assert.equal((await authorPage("june-park")).cards.length, 2);
    assert.equal((await authorPage("nico-vale")).cards.length, 1);
    assert.equal((await req("", "drafts")).status, 401);
    assert.equal(
      (await req("a", "drafts/new", "PUT", sample, 1, "https://other.invalid"))
        .status,
      403,
    );
    assert.equal(
      (
        await req(
          "a",
          "drafts/new",
          "PUT",
          sample.replace("{", '{"owner":"a",'),
        )
      ).status,
      400,
    );
    assert.equal(
      (await req("a", "drafts/new", "PUT", " ".repeat(131073))).status,
      413,
    );
    assert.deepEqual(await (await req("a", "drafts")).json(), []);
    const save = await req("a", "drafts/new", "PUT", sample);
    assert.equal(save.status, 201);
    const id = "drafts/" + ((await save.json()) as { id: string }).id;
    const privateInfo = "info/draft/" + id.split("/")[1];
    assert.equal((await req("b", privateInfo)).status, 404);
    assert.equal(
      (
        await req(
          "b",
          privateInfo,
          "PUT",
          JSON.stringify({ units: { oil: "L" } }),
        )
      ).status,
      404,
    );
    assert.equal(
      (
        await req(
          "a",
          privateInfo,
          "PUT",
          JSON.stringify({ units: { oil: "L", potatoes: "kg" } }),
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await req(
          "a",
          privateInfo,
          "PUT",
          JSON.stringify({ ingredient: "oil", unit: "kg" }),
        )
      ).status,
      400,
    );
    assert.doesNotMatch(await (await req("", "library")).text(), /potatoes/);
    assert.deepEqual(await (await req("b", "drafts")).json(), []);
    assert.equal((await req("b", id)).status, 404);
    assert.equal((await req("b", id, "PUT", sample)).status, 409);
    assert.equal((await req("b", id + "/publish", "POST")).status, 409);
    const publish = await req("a", id + "/publish", "POST");
    assert.equal(publish.status, 200);
    const slug = ((await publish.json()) as { slug: string }).slug;
    const read = async () => await (await req("", "public/" + slug)).json();
    const info = "info/r/" + slug;
    assert.match(await (await req("", "library")).text(), /potatoes/);
    const account = (await (await req("a", info)).json()) as {
      units: Record<string, string>;
    };
    assert.deepEqual(account.units, { oil: "L", potatoes: "kg" });
    const heart = JSON.stringify({ heart: true });
    assert.equal((await req("", info, "PUT", heart)).status, 401);
    assert.equal(
      (await req("b", info, "PUT", heart, 1, "https://other.invalid")).status,
      403,
    );
    for (const actor of ["a", "b", "a"])
      assert.equal((await req(actor, info, "PUT", heart)).status, 200);
    const guest = (await (await req("", info)).json()) as { authorId: string };
    assert.match(guest.authorId, /^[a-f0-9]{16}$/);
    assert.deepEqual(
      (await authorPage(guest.authorId)).cards.map((c) => c.title),
      ["Crisp skillet potatoes"],
    );
    assert.deepEqual(guest, {
      authorId: guest.authorId,
      demo: false,
      byline: "Mise cook",
      units: {},
      hearts: 2,
      liked: false,
    });
    assert.equal(
      (await req("b", info, "PUT", JSON.stringify({ heart: false }))).status,
      200,
    );
    assert.match(await (await req("", "library")).text(), /"hearts":1/);
    assert.deepEqual(await read(), JSON.parse(sample));
    const updated = sample.replace("Crisp skillet potatoes", "New title");
    assert.equal((await req("a", id, "PUT", updated)).status, 200);
    assert.equal((await req("a", id, "PUT", sample)).status, 409);
    assert.deepEqual(await read(), JSON.parse(sample));
    assert.equal((await req("a", id + "/publish", "POST")).status, 409);
    assert.equal(
      (await req("a", id + "/publish", "POST", undefined, 2)).status,
      200,
    );
    assert.deepEqual(await read(), JSON.parse(updated));
    assert.match(await (await req("", "library")).text(), /New title/);
    const rename = JSON.stringify({ name: "Chef Apple" });
    assert.equal((await req("", "profile", "PUT", rename)).status, 401);
    assert.equal(
      (await req("a", "profile", "PUT", rename, 1, "https://other.invalid"))
        .status,
      403,
    );
    assert.equal(
      (
        await req(
          "a",
          "profile",
          "PUT",
          JSON.stringify({ name: "email@example.org" }),
        )
      ).status,
      400,
    );
    assert.equal((await req("a", "profile", "PUT", rename)).status, 200);
    assert.match(await (await req("a", "session")).text(), /Chef Apple/);
    assert.doesNotMatch(await (await req("b", "session")).text(), /Chef Apple/);
    assert.match(await (await req("", info)).text(), /Chef Apple/);
    assert.match(await (await req("", "library")).text(), /Chef Apple/);
    assert.equal(
      (await req("b", id + "/publish", "DELETE", undefined, 2)).status,
      409,
    );
    assert.equal(
      (await req("a", id + "/publish", "DELETE", undefined, 1)).status,
      409,
    );
    assert.equal(
      (await req("a", id + "/publish", "DELETE", undefined, 2)).status,
      200,
    );
    assert.equal((await req("", "public/" + slug)).status, 404);
    assert.equal((await req("", info)).status, 404);
    assert.equal((await req("b", info, "PUT", heart)).status, 404);
    assert.deepEqual((await authorPage(guest.authorId)).cards, []);
    assert.doesNotMatch(await (await req("", "library")).text(), /New title/);
    assert.match(await (await req("a", id)).text(), /"slug":null/);
    assert.equal(
      (await req("a", id + "/publish", "POST", "Different name", 2)).status,
      409,
    );
    assert.equal(
      (await req("a", id + "/publish", "POST", "Chef Apple", 2, origin, true))
        .status,
      409,
    );
    assert.equal((await req("", "public/" + slug)).status, 404);
    assert.deepEqual(
      await (await req("a", id + "/publish", "POST", "Chef Apple", 2)).json(),
      { slug },
    );
    assert.match(await (await req("", info)).text(), /Chef Apple/);
    assert.deepEqual(await read(), JSON.parse(updated));
    const scan = (user: string, text: string) =>
      req(user, "capture", "POST", JSON.stringify({ text }));
    assert.equal((await scan("a", "text")).status, 503);
    Object.assign(env, {
      MISE_SCANS: "enabled",
      VISION_PROVIDER: "openai",
      VISION_API_KEY: "test",
      VISION_IMPORT_LIMIT: "4",
    });
    assert.equal((await scan("", "text")).status, 401);
    assert.equal(
      (await req("a", "capture", "POST", "{}", 1, "https://other.invalid"))
        .status,
      403,
    );
    assert.equal(
      (
        await req(
          "a",
          "capture",
          "POST",
          JSON.stringify({ image: "https://example.org/" }),
        )
      ).status,
      400,
    );
    assert.equal((await scan("a", "a".repeat(12001))).status, 400);
    const original = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = async (url, init) => {
      assert.equal(url, "https://api.openai.com/v1/responses");
      const body = JSON.parse(String(init?.body));
      assert.equal(body.store, false);
      assert.equal(body.text.format.strict, true);
      calls++;
      return Response.json({
        status: "completed",
        output: [
          {
            type: "message",
            content: [
              calls === 3
                ? { type: "refusal" }
                : {
                    type: "output_text",
                    text:
                      calls === 2
                        ? sample.replace('"amount": 20', '"amount": 25')
                        : sample,
                  },
            ],
          },
        ],
      });
    };
    try {
      const statuses = await Promise.all(
        [1, 2].map(async () => (await scan("a", "test")).status),
      );
      assert.deepEqual(statuses.sort(), [200, 429]);
      assert.match(
        await (await scan("a", "Contradictory split")).text(),
        /5 mL excess/,
      );
      assert.equal((await scan("a", "Incomplete")).status, 502);
      assert.equal((await scan("a", "Over daily quota")).status, 429);
      assert.equal((await scan("b", "test")).status, 200);
      assert.equal((await scan("c", "test")).status, 429);
      assert.equal(calls, 4);
    } finally {
      globalThis.fetch = original;
    }

    // Account quota applies across preferences and recipe edits.
    const reset = () => req("a", info, "PUT", JSON.stringify({ reset: true }));
    for (let i = 0; i < 12; i++) assert.equal((await reset()).status, 200);
    assert.equal((await reset()).status, 429);
    assert.equal((await req("b", "drafts/new", "PUT", sample)).status, 201);
    sqlite.exec("UPDATE mise_usage SET used=4999");
    const last = await Promise.all(
      ["c", "d"].map(
        async (u) => (await req(u, "drafts/new", "PUT", sample)).status,
      ),
    );
    assert.deepEqual(last.sort(), [201, 429]);
    assert.equal((await req("b", "profile", "PUT", rename)).status, 429);
    assert.equal((await req("", "library")).status, 200);
    assert.equal(
      (await req("a", id + "/publish", "DELETE", undefined, 2)).status,
      200,
    );
    sqlite.exec(
      "UPDATE mise_usage SET day='2001-01-01'; UPDATE mise_writer_usage SET day='2001-01-01'",
    );
    assert.equal((await req("a", "drafts/new", "PUT", sample)).status, 201);
    assert.equal(sqlite.prepare("SELECT used FROM mise_usage").get()?.used, 1);

    // Deleting stays free of the write budget so a full notebook can be cleared.
    const made = await req("e", "drafts/new", "PUT", sample);
    const gone = "drafts/" + ((await made.json()) as { id: string }).id;
    const kept = await req("e", "drafts/new", "PUT", sample);
    const keep = "drafts/" + ((await kept.json()) as { id: string }).id;
    const live = (await (await req("e", gone + "/publish", "POST")).json()) as {
      slug: string;
    };
    const liveInfo = "info/r/" + live.slug;
    assert.equal((await req("b", liveInfo, "PUT", heart)).status, 200);
    const units = JSON.stringify({ units: { oil: "L" } });
    assert.equal((await req("b", liveInfo, "PUT", units)).status, 200);
    const key = gone.split("/")[1];
    const rows = () =>
      [
        ["hearts", "recipe_key"],
        ["unit_choices", "recipe_key"],
        ["publications", "recipe_id"],
        ["recipes", "id"],
      ].map(
        ([table, column]) =>
          sqlite
            .prepare(`SELECT count(*) AS n FROM ${table} WHERE ${column}=?`)
            .get(key)?.n,
      );
    const total = () =>
      sqlite.prepare("SELECT count(*) AS n FROM recipes").get()?.n as number;
    const before = total();
    const remove = async (user: string, version = 1, from = origin) =>
      (await req(user, gone, "DELETE", undefined, version, from)).status;
    assert.equal(await remove("e"), 409);
    assert.deepEqual(rows(), [1, 1, 1, 1]);
    assert.equal((await req("e", gone + "/publish", "DELETE")).status, 200);
    assert.equal(await remove(""), 401);
    assert.equal(await remove("e", 1, "https://other.invalid"), 403);
    assert.equal(await remove("b"), 409);
    assert.equal(await remove("e", 2), 409);
    assert.equal(await remove("e", 0), 400);
    assert.deepEqual(rows(), [1, 1, 1, 1]);
    sqlite.exec("UPDATE mise_usage SET used=5000");
    assert.equal(await remove("e"), 200);
    assert.deepEqual(rows(), [0, 0, 0, 0]);
    assert.equal(total(), before - 1);
    assert.equal(await remove("e"), 409);
    assert.equal((await req("e", gone)).status, 404);
    assert.equal((await req("e", keep)).status, 200);
    assert.equal((await req("", "public/" + live.slug)).status, 404);
    Object.assign(
      env,
      guards((name) => name !== "MISE_ACCOUNT"),
    );
    assert.equal((await req("b", info, "PUT", "{}")).status, 429);
    assert.equal((await req("a", "drafts/new", "PUT", sample)).status, 429);
    sqlite.close();
  },
);
