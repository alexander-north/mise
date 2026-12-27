// Offline browser QA with the built UI, real Worker handlers, local test identities and in-memory SQLite.
import { chromium } from "playwright";
import { checkRecipeCard } from "./recipe-card.mjs";
import { guards } from "./guards.fixture.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import app from "../worker/index.ts";
import { createCookieCodec, sessionCookie } from "../worker/xauth/cookies.ts";

const db = new DatabaseSync(":memory:");
db.exec(
  readFileSync("migrations/0001_recipes.sql", "utf8") +
    readFileSync("migrations/0002_library.sql", "utf8") +
    readFileSync("migrations/0003_authors.sql", "utf8") +
    readFileSync("migrations/0004_visibility.sql", "utf8") +
    readFileSync("migrations/0005_imports.sql", "utf8") +
    readFileSync("migrations/0006_usage.sql", "utf8") +
    readFileSync("examples/demo.sql", "utf8"),
);
const DB = {
  batch: async (ops) => ops.map((op) => op.run()),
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
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
try {
  await checkRecipeCard(b);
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
    if (url.pathname === "/auth/login") {
      // Simulate only the return from a successful sign-in in this tab.
      user = "newcomer";
      return route.fulfill({
        contentType: "text/html",
        body:
          "<script>location.replace(" +
          JSON.stringify(url.searchParams.get("returnTo")) +
          ")</script>",
      });
    }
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
    } else if (["/support", "/privacy", "/terms"].includes(url.pathname)) {
      await route.fulfill({ path: "dist" + url.pathname + ".html" });
    } else
      await route.fulfill({
        path:
          "dist" +
          (url.pathname.startsWith("/assets/") ||
          ["/caret.svg", "/mark.svg", "/notebook.css"].includes(url.pathname)
            ? url.pathname
            : "/index.html"),
      });
  });
  const click = (name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  const discard = async () => {
    await click("Discard changes");
    await click("Yes, discard");
  };
  const fill = (name, value) => p.getByLabel(name, { exact: true }).fill(value);
  const width = async () =>
    assert.equal(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
      true,
    );
  const title = () =>
    p.getByLabel("Recipe title", { exact: true }).inputValue();
  const imported = () => p.getByLabel("Recipe JSON").inputValue();
  await p.setViewportSize({ width: 320, height: 720 });
  for (const [link, heading] of [
    ["Support", "Mise support"],
    ["Privacy", "Privacy at Mise"],
    ["Terms", "Terms of use"],
  ]) {
    await p.goto(origin);
    await p
      .getByRole("navigation", { name: "About Mise" })
      .getByRole("link", { name: link })
      .click();
    await p.getByRole("heading", { name: heading, exact: true }).waitFor();
    await p.getByText("North Star Software", { exact: true }).waitFor();
    await width();
  }
  await p.setViewportSize({ width: 360, height: 780 });
  await p.goto(origin + "/new");
  await fill("Recipe title", "Unsaved recipe");
  await p.reload();
  assert.equal(await title(), "Unsaved recipe");
  await p.locator(".brand").click();
  await p.getByRole("link", { name: "New recipe" }).click();
  assert.equal(await title(), "Unsaved recipe");
  user = "reader";
  await p.reload();
  assert.equal(await title(), "");
  user = "";
  await p.reload();
  assert.equal(await title(), "");
  await fill("Recipe title", "Guest recipe");
  await click("Account");
  await p.getByRole("link", { name: "Sign in", exact: true }).click();
  await p.waitForURL(origin + "/new", { waitUntil: "load" });
  await p.locator(".profile-panel").waitFor({ state: "hidden" });
  assert.equal(user, "newcomer");
  assert.equal(await title(), "Guest recipe");
  await discard();
  await p.reload();
  assert.equal(await title(), "");
  user = "author";
  await p.reload();
  assert.equal(await title(), "Unsaved recipe");
  await discard();
  await p.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("Storage blocked");
    };
  });
  await fill("Recipe title", "Tab only");
  await p
    .getByRole("alert")
    .filter({ hasText: "Recovery unavailable" })
    .waitFor();
  await p.locator(".brand").click();
  await p.getByRole("link", { name: "New recipe" }).click();
  assert.equal(await title(), "Tab only");
  await discard();
  await p.goto(origin + "/import");
  await p.getByLabel("Recipe JSON").waitFor();
  assert.equal(await p.getByText("Scan with OpenAI").count(), 0);
  await fill("Recipe JSON", '{"partial":');
  await p.reload();
  assert.equal(await imported(), '{"partial":');
  await p.locator(".brand").click();
  await click("Account");
  await p.getByRole("link", { name: "Import" }).click();
  assert.equal(await imported(), '{"partial":');
  await discard();
  await p.reload();
  assert.equal(await imported(), "");
  user = "";
  await p.reload();
  await click("Try the split-oil example");
  await click("Preview recipe");
  await p.getByText("Unsaved preview").waitFor();
  const preview = p.url();
  await p.reload();
  await click("Sign in to save");
  await p.route(
    "**/api/drafts/new",
    (route) =>
      route.fulfill({
        status: 503,
        json: { error: "Save unavailable" },
      }),
    { times: 1 },
  );
  await click("Save");
  await p.getByText("Save unavailable").waitFor();
  await p.reload();
  await click("Save");
  await p.waitForURL("**/draft/*");
  await p.goto(origin + "/import");
  assert.equal(await imported(), "");
  await p.goto(preview);
  await p.getByText(/This preview was local/).waitFor();
  user = "";
  await p.goto(origin + "/import");
  assert.equal(await imported(), "");
  console.log(
    "Tab recovery, account isolation, discard, simulated sign-in and preview save passed",
  );
  user = "author";
  await p.goto(origin);
  await width();
  await click("Account");
  assert.equal(await p.getByRole("button", { name: "Sign out" }).count(), 1);
  await p.getByRole("link", { name: "My profile" }).click();
  await fill("Display name", "Orchard Cook");
  await click("Save");
  await p.getByText("Name saved.").waitFor();
  await p.reload();
  await click("Account");
  await p.locator(".profile-panel strong").getByText("Orchard Cook").waitFor();
  await p.getByRole("link", { name: "Import" }).click();
  await p.locator(".import").waitFor();
  assert.match(p.url(), /\/import$/);
  await p.locator(".brand").click();
  await click("Public recipes");
  await p.getByRole("link", { name: "June Park" }).first().click();
  await p.locator(".author-heading h1").waitFor();
  assert.equal(await p.locator(".recipe-card").count(), 2);
  assert.equal(
    await p.locator(".author-heading h1").innerText(),
    "June Park recipes",
  );
  assert.doesNotMatch(await p.locator("body").innerText(), /demo/i);
  await p.locator(".brand").click();
  await p.getByRole("link", { name: "New recipe" }).click();
  await p.locator(".editor").waitFor();
  assert.match(p.url(), /\/new$/);
  assert.equal(await p.locator('dialog,[role="dialog"]').count(), 0);
  await fill("Recipe title", "Kitchen test");
  await fill("Source URL (optional)", "https://example.org/kitchen");
  await fill("Ingredient name", "Apples");
  const quantity = p.getByRole("combobox", { name: "Quantity", exact: true });
  await quantity.selectOption("range");
  await fill("Minimum", "0.5");
  await fill("Maximum", "1.25");
  await p
    .getByRole("combobox", { name: "Unit", exact: true })
    .selectOption("kg");
  await width();
  assert.match(await p.locator(".edit-quantity").innerText(), /0.5–1.25 kg/);
  assert.equal(await quantity.locator('option[value="some"]').count(), 0);
  await quantity.selectOption("to taste");
  assert.equal(await p.getByLabel("Minimum").count(), 0);
  await quantity.selectOption("exact");
  await p.getByRole("combobox", { name: "Unit", exact: true }).selectOption("");
  await fill("Amount", "2");
  await p.getByRole("combobox", { name: "Scaling" }).selectOption("whole");
  await fill("Step title", "Slice");
  await fill("Instructions", "Cut apples.");
  await p.getByLabel("Add ingredient to step").selectOption("i1");
  await p.locator(".step-use summary").click();
  const stepChoice = p.getByRole("combobox", { name: "Step quantity" });
  assert.equal(
    await stepChoice.locator('option[value="remaining"]').count(),
    0,
  );
  await p
    .getByLabel("Instructions")
    .evaluate((field) => field.setSelectionRange(4, 4));
  await click("Insert amount in instructions");
  assert.equal(
    await p.getByLabel("Instructions").inputValue(),
    "Cut {i1} apples.",
  );
  await p
    .locator(".editor section")
    .first()
    .getByLabel("Amount", { exact: true })
    .fill("3");
  assert.equal(await p.locator(".step-use input").inputValue(), "3");
  await p
    .locator(".editor section")
    .first()
    .getByLabel("Amount", { exact: true })
    .fill("2");
  await p.locator(".step-use summary").click();
  await click("Add step");
  await p.getByLabel("Add ingredient to step").last().selectOption("i1");
  await p.getByText(/All 2 is already used/).waitFor();
  await p.locator(".step-use summary").last().click();
  await p.locator(".step-use input").last().fill("2");
  await p.getByLabel("Step title").last().fill("Finish");
  await p.getByLabel("Instructions").last().fill("Use the rest.");
  await click("Save");
  await p.locator(".editor .error").waitFor();
  assert.match(await p.locator(".editor .error").innerText(), /2 excess/);
  await p.getByText(/Numbers you type in instructions stay fixed/).waitFor();
  await stepChoice.selectOption("remaining");
  await width();
  await p
    .getByRole("button", { name: "Remove step", exact: true })
    .last()
    .click();
  await click("Save");
  await p.locator(".step").first().waitFor();
  await width();
  assert.match(await p.locator(".step").innerText(), /Cut 2 apples/);
  await p.locator(".amount").first().click();
  await fill("Quantity for Apples", "2.5");
  await p.getByText("2 · 1 batch", { exact: true }).waitFor();
  await click("3 · 1.5 batches");
  await click("Scale recipe");
  assert.match(await p.locator(".step").innerText(), /Cut 3 apples/);
  const firstSaved = p.url();
  await p.goto(origin + "/new");
  assert.equal(await title(), "");
  await p.goto(firstSaved);
  const visibility = p.getByRole("switch", { name: "Public recipe" });
  const expectVisibility = async (visible) => {
    await p.locator('[role=switch][aria-checked="' + visible + '"]').waitFor();
    assert.equal(await visibility.innerText(), visible ? "Public" : "Private");
  };
  await expectVisibility(false);
  await visibility.click();
  await p.getByText(/Anyone can read/).waitFor();
  assert.equal(await p.locator(".actions input").count(), 0);
  await click("Cancel");
  await expectVisibility(false);
  await visibility.click();
  await click("Make public");
  await expectVisibility(true);
  await width();
  const href = await p.getByText("View public recipe").getAttribute("href");
  const draft = p.url();
  assert.match(href, /^\/r\/[a-z0-9]{9}-kitchen-test$/);
  assert.match(draft, /\/draft\/[a-z0-9]{9}-kitchen-test$/);
  assert.equal(
    await p.getByText("Source", { exact: true }).getAttribute("href"),
    "https://example.org/kitchen",
  );
  await visibility.click();
  await expectVisibility(false);
  assert.equal(await p.getByText("View public recipe").count(), 0);
  await visibility.click();
  await click("Make public");
  await expectVisibility(true);
  assert.equal(
    await p.getByText("View public recipe").getAttribute("href"),
    href,
  );
  console.log(
    "Profile, range inputs, private save, visibility and stable URL passed",
  );
  await p.goto(origin + href);
  await click("Edit");
  await p.locator(".editor").waitFor();
  assert.equal(p.url(), draft + "/edit");
  assert.equal(
    await p.getByRole("button", { name: "Make a personal copy" }).count(),
    0,
  );
  await fill("Recipe title", "Revised version");
  await p.reload();
  assert.equal(await title(), "Revised version");
  await click("Save");
  await click("Update public version");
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
  assert.match(await p.locator(".byline").innerText(), /Orchard Cook/);
  await click("Give heart");
  await p.locator(".heart[aria-pressed=true]").waitFor();
  for (const suffix of ["", "/edit", "/json"]) {
    await p.goto(origin + href + suffix);
    await p.getByRole("button", { name: "Make a personal copy" }).waitFor();
    assert.equal(p.url(), origin + href);
    assert.equal(
      await p.getByRole("button", { name: "Edit", exact: true }).count(),
      0,
    );
    assert.equal(await p.locator(".editor,.import,a[download]").count(), 0);
  }
  await p.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await click("Copy JSON");
  const copied = JSON.parse(
    await p.evaluate(() => navigator.clipboard.readText()),
  );
  assert.equal(copied.title, "Kitchen test");
  assert.equal(copied.schemaVersion, 1);
  assert.ok(!("owner" in copied));
  await click("Make a personal copy");
  await expectVisibility(false);
  assert.doesNotMatch(
    await p.locator(".intro").innerText(),
    /personal copy|saved privately/i,
  );
  console.log(
    "Owner and reader controls, direct edit routes, clipboard and personal copy passed",
  );
  assert.match(await p.locator(".byline").innerText(), /reader Cook/);
  await p.reload();
  await p.locator(".actions").waitFor();
  assert.match(p.url(), /\/draft\//);
  await click("Edit");
  await fill("Recipe title", "Independent copy");
  await click("Save");
  await expectVisibility(false);
  assert.notEqual(p.url(), draft);
  await p.goto(origin + href);
  assert.equal(await p.locator("h1").innerText(), "Kitchen test");

  await p.locator(".brand").click();
  await p.getByText("Independent copy").waitFor();
  user = "author";
  await p.goto(draft);
  await click("Update public version");
  await click("Confirm update");
  await p
    .getByRole("link", { name: "View public recipe" })
    .filter({ visible: true })
    .waitFor();
  await p.locator('a[href$="-revised-version"]').waitFor();
  await click("Account");
  await p.getByRole("link", { name: "My profile" }).click();
  await fill("Display name", "New Name");
  await click("Save");
  await p.getByText("Name saved.").waitFor();
  user = "reader";
  const short = href.split("-")[0];
  for (const route of [href, short]) {
    await p.goto(origin + route);
    assert.equal(await p.locator("h1").innerText(), "Revised version");
    assert.match(await p.locator(".byline").innerText(), /New Name/);
  }
  await click("Share link");
  assert.equal(
    await p.evaluate(() => navigator.clipboard.readText()),
    origin + short,
  );
  await p.locator(".brand").click();
  await p.getByText("Independent copy").waitFor();
  assert.equal(await p.locator(".recipe-card").count(), 1);
  await click("Public recipes");
  await p.getByText("Caramelized Pad Thai").click();
  await width();
  await click("Adjust");
  await click("US customary");
  await p.locator(".ingredient").first().getByText("7.76 oz").waitFor();
  await width();
  await p.reload();
  await p.locator(".ingredient").first().getByText("7.76 oz").waitFor();
  await click("Adjust");
  await click("Author defaults");
  await p.locator(".ingredient").first().getByText("220 g").waitFor();
  await click("Close adjustment");
  await p.locator(".check-item").filter({ hasText: "Neutral oil" }).click();
  assert.equal(await p.locator(".step:has(mark)").count(), 4);
  await p.locator(".amount").first().click();
  await fill("Quantity for Dry rice noodles", "115");
  await click("Scale recipe");
  assert.match(await p.locator(".ingredient").first().innerText(), /115 g/);
  await click("Start cooking");
  const track = async (active, view, completed) => {
    const text = (sel) => p.locator(".jump " + sel).allTextContents();
    assert.deepEqual(
      await text('[aria-current="step"]'),
      active ? [String(active)] : [],
    );
    assert.deepEqual(await text('[aria-pressed="true"]'), [String(view)]);
    assert.deepEqual(await text(".complete"), completed.map(String));
    assert.equal(await p.locator(".jump svg").count(), 0);
  };
  await p.locator(".jump").waitFor();
  await track(1, 1, []);
  await click("Go to step 5");
  await track(1, 5, []);
  await click("Go to step 1");
  await click("Done");
  await track(2, 2, [1]);
  await click("Go to step 6");
  await track(2, 6, [1]);
  await click("Done");
  await track(2, 2, [1, 6]);
  await click("Go to step 6");
  await click("Undo");
  await track(2, 2, [1]);
  await click("Go to step 6");
  await click("Done");
  for (const n of [2, 3, 4, 5]) await click("Done");
  await track(7, 7, [1, 2, 3, 4, 5, 6]);
  await click("Done");
  await click("Done");
  await track(0, 8, [1, 2, 3, 4, 5, 6, 7, 8]);
  await click("Cook again");
  await track(1, 1, []);
  console.log(
    "Nonlinear steps, undo, completion, profile and full-page authoring passed",
  );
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
  // A reload keeps the step and batch. Back returns to the recipe.
  assert.match(await p.locator(".cook h1").innerText(), /Brown the tofu/);
  await p.goBack();
  await p.locator(".cook").waitFor({ state: "detached" });
  assert.equal(p.url(), origin + "/r/a791ff5f-caramelized-pad-thai");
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
  const panel = p.locator(".list .fold").first();
  const amountButton = p.locator(".amount").first();
  await amountButton.click();
  await panel.waitFor({ state: "attached" });
  assert.match(
    await panel.evaluate((el) => getComputedStyle(el).transitionProperty),
    /grid-template-rows/,
  );
  await amountButton.click();
  await amountButton.click();
  await p.getByRole("button", { name: "Close quantity controls" }).waitFor();
  await click("Close quantity controls");
  await panel.waitFor({ state: "detached" });
  await p.emulateMedia({ reducedMotion: "reduce" });
  await amountButton.click();
  assert.equal(
    await panel.evaluate((el) => el.getAnimations({ subtree: true }).length),
    0,
  );
  await click("Close quantity controls");
  await panel.waitFor({ state: "detached" });
  console.log("Panel reversal and reduced motion passed");
  user = "unit-author";
  await p.goto(origin + "/import");
  await click("Try the split-oil example");
  await click("Preview recipe");
  await click("Edit");
  await p.locator("summary").first().click();
  await p.getByRole("combobox", { name: "Display unit" }).selectOption("kg");
  await click("Save");
  await expectVisibility(false);
  await visibility.click();
  await click("Make public");
  await expectVisibility(true);
  const publishedUnits = await p
    .getByText("View public recipe")
    .getAttribute("href");
  user = "unit-reader";
  await p.goto(origin + publishedUnits);
  await p.locator(".ingredient").first().getByText("0.4 kg").waitFor();
  await p.locator(".amount").first().click();
  await p.getByLabel("Unit for Cooked potatoes").selectOption("g");
  await p.locator(".ingredient").first().getByText("400 g").waitFor();
  await p.reload();
  await p.locator(".ingredient").first().getByText("400 g").waitFor();
  user = "fresh";
  await p.reload();
  await p.locator(".ingredient").first().getByText("0.4 kg").waitFor();
  console.log(
    "Whole-item suggestion and independent author/reader units passed",
  );
  user = "unit-author";
  await p.goto(origin + "/?view=mine");
  await p.locator(".recipe-card h2 a").first().click();
  await expectVisibility(true);
  const removal = p.getByRole("button", { name: "Delete recipe" });
  assert.equal(await removal.count(), 0);
  await visibility.click();
  await expectVisibility(false);
  await removal.click();
  await p.getByText(/This permanently deletes/).waitFor();
  await width();
  await click("Cancel");
  await p.getByText(/This permanently deletes/).waitFor({ state: "detached" });
  await p.reload();
  await removal.click();
  await click("Delete permanently");
  await p.getByRole("heading", { name: "Start your collection" }).waitFor();
  await p.goto(origin + publishedUnits);
  await p.getByText("Recipe or page not found.").waitFor();
  console.log("Private-only delete, cancel and confirmed removal passed");
  // Fractions, keyboard entry, splits, order and undo.
  user = "writer";
  await p.goto(origin + "/new");
  await fill("Recipe title", "Fraction bread");
  const list = p.locator(".editor section").first();
  const method = p.locator(".editor section").last();
  await list.getByLabel("Ingredient name").fill("Milk");
  await p.keyboard.press("Enter");
  await p.keyboard.type("half");
  await list.getByText(/Enter a number such as/).waitFor();
  await click("Save");
  assert.match(p.url(), /\/new$/);
  await fill("Amount", "");
  await p.keyboard.type("1/2");
  assert.equal(await p.evaluate(() => document.activeElement.value), "1/2");
  await list
    .getByRole("combobox", { name: "Unit", exact: true })
    .selectOption("US cup");
  await list.getByLabel("Amount", { exact: true }).focus();
  await p.keyboard.press("Enter");
  await p.keyboard.type("Oil");
  await p.keyboard.press("Enter");
  await p.keyboard.type("3");
  await list.getByLabel("Section heading").last().fill("For the pan");
  await list.getByLabel("Optional ingredient").last().check();
  await fill("Step title", "Mix");
  await fill("Instructions", "Mix it.");
  await method.getByLabel("Add ingredient to step").selectOption("i1");
  await method.getByLabel("Add ingredient to step").selectOption("i2");
  await click("Add step");
  await p.keyboard.type("Fry");
  await p.keyboard.press("Enter");
  await p.keyboard.type("Fry it.");
  await method.getByLabel("Add ingredient to step").last().selectOption("i2");
  await method.getByText(/All 3 is already used in other steps/).waitFor();
  await method.locator(".step-use summary").last().click();
  await method.getByRole("button", { name: "Remove Oil from step" }).click();
  await click("Move Fry up");
  assert.deepEqual(
    await method
      .getByLabel("Step title")
      .evaluateAll((all) => all.map((el) => el.value)),
    ["Fry", "Mix"],
  );
  await click("Move Fry down");
  await method
    .getByRole("button", { name: "Remove step", exact: true })
    .last()
    .click();
  await click("Undo");
  assert.equal(
    await method.getByLabel("Step title").last().inputValue(),
    "Fry",
  );
  await width();
  await click("Save");
  await p.waitForURL("**/draft/*");
  assert.match(await p.locator(".step").first().innerText(), /½ US cup/);
  assert.match(await p.locator(".list").innerText(), /Oil \(optional\)/);
  assert.match(await p.title(), /^Fraction bread · Mise$/);
  const bread = p.url();
  const breadId = bread.match(/draft\/([a-z0-9]{9})/)[1];
  assert.equal(
    JSON.parse(
      db.prepare("SELECT draft FROM recipes WHERE id=?").get(breadId).draft,
    ).ingredients[0].amount,
    0.5,
  );
  console.log("Fraction entry, keyboard writing, order and undo passed");

  // Someone else saves first. Nothing is overwritten and nothing is lost.
  const elsewhere = (title) =>
    db
      .prepare(
        "UPDATE recipes SET revision=revision+1,draft=json_set(draft,'$.title',?) WHERE id=?",
      )
      .run(title, breadId);
  const stored = () =>
    db
      .prepare(
        "SELECT revision,json_extract(draft,'$.title') AS title FROM recipes WHERE id=?",
      )
      .get(breadId);
  await click("Edit");
  await fill("Description", "Long edits");
  elsewhere("Changed elsewhere");
  await click("Save");
  await p.getByText(/changed or deleted elsewhere/).waitFor();
  assert.equal(stored().title, "Changed elsewhere");
  await click("Open latest version");
  await p.getByText(/This recipe changed after/).waitFor();
  assert.equal(await title(), "Changed elsewhere");
  await click("Restore my edits");
  assert.equal(await title(), "Fraction bread");
  assert.equal(await p.getByLabel("Description").inputValue(), "Long edits");
  assert.equal(stored().title, "Changed elsewhere");
  await click("Save");
  await p.locator(".step").first().waitFor();
  assert.deepEqual({ ...stored() }, { revision: 3, title: "Fraction bread" });
  await click("Edit");
  await fill("Description", "Second edits");
  elsewhere("Changed again");
  await click("Save");
  await click("Save mine as a new recipe");
  await p.waitForURL((url) => !url.pathname.includes(breadId));
  await p.locator(".intro").getByText("Second edits").waitFor();
  assert.equal(stored().title, "Changed again");
  // An ended session offers a way back in with the edits kept.
  await click("Edit");
  await fill("Description", "Late edits");
  user = "";
  await click("Save");
  await p.getByRole("link", { name: "Sign in again" }).waitFor();
  user = "writer";
  await p.reload();
  assert.equal(await p.getByLabel("Description").inputValue(), "Late edits");
  await p.route("**/api/drafts/*", (route) => route.abort(), { times: 1 });
  await click("Save");
  await p.getByText(/Can’t reach Mise/).waitFor();
  await discard();
  console.log("Save conflicts, ended sessions and offline saves passed");

  // Search, hearted recipes and paging.
  const seed = JSON.parse(readFileSync("src/example.json", "utf8"));
  for (let i = 0; i < 55; i++) {
    const id = "seed" + String(i).padStart(5, "0");
    const doc = JSON.stringify({ ...seed, title: "Seeded dish " + i });
    db.prepare("INSERT INTO recipes(id,owner_id,draft) VALUES(?,?,?)").run(
      id,
      "seeder",
      doc,
    );
    db.prepare(
      "INSERT INTO publications(slug,recipe_id,document,revision) VALUES(?,?,?,1)",
    ).run("pub" + id.slice(-6), id, doc);
  }
  await p.goto(origin + "/?view=public");
  await click("Show more");
  await p.waitForFunction(
    () => document.querySelectorAll(".recipe-card").length > 51,
  );
  await click("Account");
  await p.getByRole("link", { name: "My recipes" }).click();
  await p.getByRole("heading", { name: "Changed again" }).waitFor();
  assert.equal(await p.locator(".recipe-card").count(), 2);
  await fill("Search recipes", "AGAIN");
  await p.waitForFunction(
    () => document.querySelectorAll(".recipe-card").length === 1,
  );
  await click("Public recipes");
  await p.getByRole("heading", { name: "Seeded dish 9" }).waitFor();
  await fill("Search recipes", "dish 42");
  await p.getByRole("heading", { name: "Seeded dish 42" }).waitFor();
  await p.waitForFunction(
    () => document.querySelectorAll(".recipe-card").length === 1,
  );
  await width();
  await p.getByRole("link", { name: "Seeded dish 42" }).click();
  await click("Give heart");
  await p.locator(".heart[aria-pressed=true]").waitFor();
  await p.goBack();
  await p.getByRole("heading", { name: "Seeded dish 42" }).waitFor();
  assert.equal(await p.getByLabel("Search recipes").inputValue(), "dish 42");
  await fill("Search recipes", "nothing like this");
  await p.getByRole("heading", { name: "No matches" }).waitFor();
  await click("Clear search");
  await p.getByRole("button", { name: "Show more" }).waitFor();
  await click("Hearted");
  await p.getByRole("heading", { name: "Seeded dish 42" }).waitFor();
  await p.waitForFunction(
    () => document.querySelectorAll(".recipe-card").length === 1,
  );
  await width();
  user = "";
  await p.goto(origin + "/?view=public");
  await p.locator(".recipe-card").first().waitFor();
  assert.equal(await p.getByRole("button", { name: "Hearted" }).count(), 0);
  // A failed session check must not pass for being signed out.
  await p.route("**/api/session", (route) => route.abort(), { times: 1 });
  await p.reload();
  await click("Try again");
  await p.locator(".recipe-card").first().waitFor();
  assert.doesNotMatch(await p.locator("body").innerText(), /North Star/);
  console.log("Paging, search, hearted recipes and session retry passed");
  user = "unit-author";
  Object.assign(env, {
    MISE_SCANS: "enabled",
    VISION_PROVIDER: "openai",
    VISION_API_KEY: "fixture",
    VISION_IMPORT_LIMIT: "3",
  });
  await p.goto(origin + "/import");
  await fill("Recipe JSON", "unfinished");
  await click("Scan with OpenAI");
  await width();
  await p.route("**/api/capture", async (route) => {
    const data = route.request().postDataJSON();
    assert.ok(
      data.text === "Beans" ||
        data.image.startsWith("data:image/jpeg;base64,/9j/"),
    );
    await route.fulfill({
      json: {
        json: readFileSync("src/example.json", "utf8"),
        errors: [],
        warnings: [],
      },
    });
  });
  await click("Text");
  await fill("Recipe text", "Beans");
  await click("Send to OpenAI");
  await p.getByText(/Check the transcription/).waitFor();
  await p.reload();
  assert.match(await imported(), /Crisp skillet potatoes/);
  await click("Paste recipe JSON");
  assert.equal(await imported(), "unfinished");
  await click("Scan with OpenAI");
  await discard();
  const fixture = await p.screenshot({ type: "png" });
  await p.locator('input[type="file"]').setInputFiles({
    name: "mock.png",
    mimeType: "image/png",
    buffer: fixture,
  });
  await click("Send to OpenAI");
  await p.getByText(/Check the transcription/).waitFor();
  await click("Preview recipe");
  await p.getByRole("heading", { name: "Crisp skillet potatoes" }).waitFor();
  await p.getByLabel("Batch multiplier").selectOption("2");
  for (const media of ["screen", "print"]) {
    await p.emulateMedia({ media });
    const method = await p.locator(".step").allInnerTexts();
    assert.match(method[0], /20 mL/);
    assert.match(method[1], /40 mL/);
    assert.match(await p.locator(".list").innerText(), /60 mL/);
  }
  await p.emulateMedia({ media: "screen" });
  await click("Start cooking");
  assert.match(await p.locator(".cook").innerText(), /20 mL/);
  await click("Done");
  assert.match(await p.locator(".cook").innerText(), /40 mL/);
  console.log(
    "Hosted text and image, independent JSON work, doubled split in print and cooking passed",
  );
  assert.deepEqual(errors, []);
  console.log(
    "Private edits, anonymous read, private access denial and independent copy passed",
  );
} finally {
  await b.close();
  db.close();
}
