// Offline browser QA with the built UI, real Worker handlers, local test identities and in-memory SQLite.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import app from "../worker/index.ts";
import { createCookieCodec, sessionCookie } from "../worker/.sdk/cookies.ts";

const db = new DatabaseSync(":memory:");
db.exec(readFileSync("migrations/0001_recipes.sql", "utf8"));
const DB = {
  prepare: (sql) => ({
    bind: (...args) => {
      const stmt = db.prepare(sql);
      return {
        run: () => ({ meta: stmt.run(...args) }),
        all: () => ({ results: stmt.all(...args) }),
        first: (name) => {
          const row = stmt.get(...args);
          return name ? row?.[name] : row;
        },
      };
    },
  }),
};
const origin = "https://mise.invalid";
const env = {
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
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
try {
  const p = await b.newPage({
    viewport: { width: 360, height: 780 },
    isMobile: true,
    hasTouch: true,
  });
  p.setDefaultTimeout(3500);
  const errors = [];
  p.on("pageerror", (err) => errors.push(err.message));
  let user = "author";
  await p.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    assert.equal(url.origin, origin);
    if (url.pathname.startsWith("/api/")) {
      const cookie = user
        ? sessionCookie +
          "=" +
          (await codec.seal(sessionCookie, {
            issuer: env.ISSUER,
            sub: user,
            expiresAt: Math.floor(Date.now() / 1000) + 300,
          }))
        : "";
      const response = await app.request(
        url.href,
        {
          method: request.method(),
          headers: { ...request.headers(), cookie },
          body: request.postData() ?? undefined,
        },
        env,
      );
      await route.fulfill({
        status: response.status,
        body: await response.text(),
        contentType: "application/json",
      });
    } else
      await route.fulfill({
        path:
          "dist" +
          (url.pathname.startsWith("/assets/") ? url.pathname : "/index.html"),
      });
  });
  const click = (name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  const fill = (name, value) => p.getByLabel(name, { exact: true }).fill(value);
  const width = async () =>
    assert.equal(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
      true,
    );
  await p.goto(origin);
  await width();
  await click("Import");
  await click("Enter manually");
  await fill("Recipe title", "Kitchen test");
  await fill("Ingredient name", "Apples");
  await fill("Amount", "2");
  await p.getByRole("combobox", { name: "Scaling" }).selectOption("whole");
  await fill("Step title", "Slice");
  await fill("Instructions", "Cut {i1} apples.");
  await p.getByLabel("Add ingredient to step").selectOption("i1");
  await click("Preview changes");
  await width();
  assert.match(await p.locator(".step").innerText(), /Cut 2 apples/);
  await click("Save private draft");
  await click("Publish");
  await click("Confirm publication");
  const href = await p.getByText("View public recipe").getAttribute("href");
  const draft = p.url();
  console.log("Manual entry, private save and publication passed");
  await click("Edit");
  await fill("Recipe title", "Revised version");
  await click("Preview changes");
  await click("Save private draft");
  await click("Publish changes");
  await click("Cancel");
  user = "";
  await p.goto(origin + href);
  assert.equal(await p.locator("h1").innerText(), "Kitchen test");
  await p.goto(draft);
  await p
    .getByText("Sign in to open your recipes.", { exact: false })
    .first()
    .waitFor();
  user = "reader";
  await p.goto(origin + href);
  await click("Make a private copy");
  await click("Edit");
  await fill("Recipe title", "Independent copy");
  await click("Preview changes");
  await click("Save private draft");
  await click("Publish");
  assert.notEqual(p.url(), draft);
  await p.goto(origin + href);
  assert.equal(await p.locator("h1").innerText(), "Kitchen test");
  assert.deepEqual(errors, []);
  console.log(
    "Private edits, anonymous read, private access denial and independent copy passed",
  );
} finally {
  await b.close();
  db.close();
}
