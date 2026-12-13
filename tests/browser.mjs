// Offline browser QA with the built UI, real Worker handlers, local test identities and in-memory SQLite.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import app from "../worker/index.ts";
import { createCookieCodec, sessionCookie } from "../worker/.sdk/cookies.ts";

const db = new DatabaseSync(":memory:");
db.exec(
  readFileSync("migrations/0001_recipes.sql", "utf8") +
    readFileSync("migrations/0002_library.sql", "utf8"),
);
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
            name: user + " Cook",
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
  await fill("Source URL (optional)", "https://example.org/kitchen");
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
  assert.match(href, /^\/r\/[a-z0-9]{9}-kitchen-test$/);
  assert.match(draft, /\/draft\/[a-z0-9]{9}-kitchen-test$/);
  assert.equal(
    await p.getByText("Source", { exact: true }).getAttribute("href"),
    "https://example.org/kitchen",
  );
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
  assert.match(await p.locator(".byline").innerText(), /author Cook/);
  await click("Give heart");
  await p.locator(".heart[aria-pressed=true]").waitFor();
  await click("Make a private copy");
  await p.getByText(/Your private copy/).waitFor();
  assert.match(await p.locator(".byline").innerText(), /reader Cook/);
  await p.reload();
  await p.locator(".actions").waitFor();
  assert.match(p.url(), /\/draft\//);
  await click("Edit");
  await fill("Recipe title", "Independent copy");
  await click("Preview changes");
  await click("Save private draft");
  await click("Publish");
  assert.notEqual(p.url(), draft);
  await p.goto(origin + href);
  assert.equal(await p.locator("h1").innerText(), "Kitchen test");

  await p.locator(".brand").click();
  await p.getByText("Independent copy").waitFor();
  assert.equal(await p.locator(".recipe-card").count(), 1);
  await click("Public recipes");
  await p.getByText("Caramelized Pad Thai").click();
  await width();
  await p.locator(".check-item").filter({ hasText: "Neutral oil" }).click();
  assert.equal(await p.locator(".step:has(mark)").count(), 4);
  await p.locator(".amount").first().click();
  await fill("Quantity for Dry rice noodles", "115");
  await click("Scale recipe");
  assert.match(await p.locator(".ingredient").first().innerText(), /115 g/);
  await click("Start cooking");
  await click("Go to step 4");
  await p.getByLabel("Unit for Neutral oil").selectOption("US fl oz");
  await p
    .locator(".unit-pill")
    .filter({ hasText: "US fl oz" })
    .first()
    .waitFor();
  await p.waitForFunction(() =>
    document
      .querySelector(".unit-pill strong")
      ?.textContent.includes("US fl oz"),
  );
  await click("Ingredients");
  assert.equal(await p.locator("dialog").count(), 0);
  await p.locator(".cook .amount").first().click();
  assert.equal(await p.locator(".cook input[type=number]").count(), 0);
  await click("Step 4");
  assert.match(await p.locator(".cook h1").innerText(), /Brown the tofu/);
  await p.evaluate(() => localStorage.clear());
  await p.reload();
  await p
    .locator(".ingredient")
    .filter({ hasText: "Neutral oil" })
    .filter({ hasText: "US fl oz" })
    .waitFor();
  await width();
  user = "author";
  await p.reload();
  await p
    .locator(".ingredient")
    .filter({ hasText: "Neutral oil" })
    .filter({ hasText: "48 mL" })
    .waitFor();
  console.log(
    "Account units, ingredient highlights, inline scale, navigation, author byline and heart passed",
  );
  assert.deepEqual(errors, []);
  console.log(
    "Private edits, anonymous read, private access denial and independent copy passed",
  );
} finally {
  await b.close();
  db.close();
}
