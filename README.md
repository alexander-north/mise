# Mise

A mobile cookbook, recipe editor and kitchen print view. The Mise wordmark returns to the library. Switch between My recipes and Public recipes, start with New recipe, or choose Import from the profile dropdown. The machine-readable schema is served at `/api/schema/v1`.

Mise is open source under the [MIT license](LICENSE). Outside contributions are currently paused.

The [ChatGPT plugin prototype](CHATGPT.md) adds an optional MCP server and a recipe card inside chat. It is disabled by default and independent of hosted imports.

## Interface conventions

- Keep the site free of modal dialogs. Use inline controls for adjustments and separate pages for creation, editing and import. Check 320 px phones, short landscape screens, touch targets and keyboard focus around the fixed cooking footer.
- In Cook mode, the active step is the first incomplete step. Gold marks the active step, burnt orange marks completed steps and tan marks a preview. The dashed outline follows the step in view. Done marks only the viewed step and returns to the first incomplete step. Undo reopens a completed step. The browser Back button leaves Cook mode for the recipe. The batch, step, completed steps and checked ingredients survive reloads in the same tab. Finish, deleting the recipe or a change to its content clears them.

## Local setup

Use Node 24 and npm. Run `npm ci`, then `npm run build` and `npm test`. Without sign-in settings, Mise supports anonymous use. Copy `wrangler.example.jsonc` to ignored `wrangler.jsonc` and configure your own D1 database and Worker names. Use `npx wrangler d1 migrations apply DB --local` followed by `npm run preview` to serve the build. For UI development, keep that running on port 8787 and start `npm run dev` in another terminal.

Accounts use [x-auth](https://github.com/alexander-north/x-auth), a self-hosted OpenID Connect issuer. Its Apache-2.0 client is included in [worker/xauth](worker/xauth/README.md). To enable sign-in, run your own issuer, register Mise as a confidential client and configure the exact HTTPS APP_ORIGIN with the registered /auth/callback, ISSUER, CLIENT_ID, CLIENT_SECRET and a separate SESSION_SECRET. Use ignored .dev.vars for a separate local registration. Keep provider and deployment credentials out of the client. No vision service is required.

The local browser test requires Chromium. Run `npx playwright install chromium` or set CHROME_PATH to an installed Chromium executable, then `npm run test:browser` after building. It uses disposable local test identities and SQLite.

## Mise traffic and cost controls

The example configuration targets a dedicated Mise Worker and D1 database. Keep the five numeric rate-limit namespaces exclusive to Mise. Use distinct namespaces for separate environments. Before release copy the `ratelimits`, `limits`, `observability`, `workers_dev` and `vars.MISE_SCANS` settings into the ignored wrangler.jsonc (plain JSON), retain the custom domain, and apply migrations through 0006 to Mise only. The npm deployment check rejects missing guards or enabled scans. Workers Free rejects the 30 ms CPU setting and enforces a smaller limit itself, so omit `limits` there. Keep it on a paid plan. The deployment check accepts either and prints a reminder when it is missing.

- Per minute per Cloudflare location, each IP gets 120 API reads, 40 mutations and 15 authentication requests. Signed-in mutations also share a 30 per minute account limit. Each traffic category has its own aggregate ceiling of 600 per minute per location. Native counters are approximate. Missing limiters fail closed. A throttle returns 429 with Retry-After. Static assets bypass these checks.
- D1 atomically reserves 500 write units per writer and 5,000 across Mise per UTC day. Draft saves, publishing, profile updates, hearts and unit changes cost one unit per attempt. Batch preferences cost one per five entries, rounded up. A reset reserves the maximum 40 units. Attempts can count even when later validation fails. When exhausted, reads, taking recipes private and deleting them remain available subject to minute limits. The counters store the latest day and usage for each writer.
- Watch the Mise Worker logs for mise.write_budget at 80%, 98% and 100%, and mise.throttled for minute limits. Warnings omit request data. Automatic invocation logs are disabled. These local warnings do not send emails or change provider billing. Rejected traffic still invokes the Worker. These limits cannot guarantee a dollar maximum.
- Run npm run test:limits with Node 24 to exercise local Wrangler rate bindings and ephemeral D1. The other tests include simulated signed-in sessions and provider responses.

## Recipe import

Manual entry and **Paste recipe JSON** work without a model key. Copy instructions for the current schema and a complete example. JSON stays in the tab through validation and preview. One outer Markdown code fence is ignored. **Scan with OpenAI** is optional and requires sign-in. Its tab appears only when hosted imports are on. The cook explicitly chooses to send text or one photo. Check the transcription before saving, especially handwritten numbers and repeated ingredients.

Hosted imports stay off even if old provider credentials remain. For isolated local testing only, set MISE_SCANS=enabled, apply migration `0005_imports.sql`, set the Worker secret `VISION_API_KEY` and configure `VISION_PROVIDER=openai` and `VISION_IMPORT_LIMIT` as a positive integer. For example, `30` allows 30 provider attempts across all accounts for that database, including earlier reservations. Set the cap against current provider prices. It counts requests rather than dollars. Remove the provider setting to turn scans off.

- The Worker reserves a slot atomically before dispatch. Each account gets three attempts per UTC day. Duplicate submissions by the same account on the same day are blocked, and failed attempts consume a slot. D1 keeps the account key, UTC day and a fingerprint only.
- The browser accepts JPEG, PNG and WebP files up to 16 MB. It re-encodes one JPEG frame at up to 2048 pixels per side. The request is limited to 4 MiB. Text is limited to 12,000 characters and 16,000 UTF-8 bytes.
- The server uses the [Responses API](https://developers.openai.com/api/docs/guides/structured-outputs) with `gpt-4.1-mini`, `store: false`, a 6,000-token output limit and a 60-second timeout. The full Mise validator runs after extraction and again before saving. Invalid totals remain editable. A provider error leaves the independent JSON path available.

## Deployment

Configure the DB binding, custom domain route with custom_domain enabled, and Worker secrets for the five identity settings. Scope Cloudflare credentials to the deployment process. Check the target and pending migrations. Run `npx wrangler d1 migrations apply DB --remote` and `npm run deploy` only for an approved release. Verify /api/health, /api/session, a real browser login and public reads. For a compatible schema, use Wrangler rollback with the previous verified Worker version. Rolling back a Worker does not reverse D1 writes. After migration 0004, deploy only versions that filter on publication visibility. Older versions could show hidden recipes.

## Library and sharing

- Public author pages use opaque IDs rather than account identifiers. My profile sets a single display name across existing and future public recipes. Optional sample data in `examples/demo.sql` creates two fictional author profiles and three recipes. The sample profiles have no sign-in credentials. Apply only once after migrations on an empty demo database.
- Share copies `/r/<id>`. The optional title in `/r/<id>-<title>` is cosmetic. Only the stable ID is used for lookup. Publication lists a snapshot with a public byline and any source URL. Sharing a draft link does not grant access. Unsaved preview paths are local to the tab.
- A signed-in copy creates an independent private recipe. Hearts are reversible and counted once per account. **Hearted** lists the signed-in reader’s own hearted recipes while they stay public, newest publication first. Signed-in readers save units per recipe in D1. Guest preferences on public recipes stay in local storage. Tap an ingredient amount to scale by that ingredient or change the display unit. In Cook mode only unit changes are available. A personal copy keeps the reader’s unit choices.
- Search covers titles and descriptions. My recipes are filtered in the browser. Public and hearted recipes use the `q` parameter of `/api/library` and `/api/hearted`, limited to 80 characters and matched literally. Letter case is ignored for A–Z only on the server.

## Known limits

- Unfinished manual entries, pasted text, JSON and previews use tab session storage scoped to a guest or signed-in account. Reloads and internal navigation retain them. Successful saves and explicit discard clear the matching work. A guest signing in from a pending form can carry it forward without replacing an existing account draft. Source photos are never cached. Closing a tab can lose unfinished work. If storage is blocked, the UI warns about the risk.
- Saved drafts and published snapshots are independent. New drafts are limited to 100 per account. **Delete recipe** on a private recipe permanently removes it with its hearts, saved unit choices and former public link. Switch a public recipe to Private first. Public links stay live after editing until the owner confirms Update public version or switches to Private. Public restores the same link with the current content after inline confirmation. Independent copies remain with their owners.
- A save never overwrites a version saved elsewhere. Open the latest version and restore the unsaved edits there, or save them as a new recipe.
- New recipe and Edit share the recipe layout. Amounts accept decimals and fractions such as `1/2`, `1 1/2` or `½`. A comma counts as a decimal mark except where it could separate thousands. Recipes store plain numbers. Choose an exact amount, a decimal range, or a qualitative quantity. The unit dropdown preserves unfamiliar units on imported recipes. Only steps can specify some or remaining.
- Step amounts use {ingredient-id} placeholders. Times and temperatures stay in the step text. An author needs to check free text for any quantities entered literally.
- Adjust and inline controls use the reader's chosen unit, then the author's optional `displayUnit`, then the original `unit`. The recipe and all allocations stay in source units. Metric and US presets preserve the measurement type, choose a unit to suit the amount and leave units already in that system alone. Cups, spoons and counts show common fractions when within 0.0035 of the value. Weights and metric volumes stay decimal. Author defaults clears per-recipe overrides.
- Cross-type choices are estimates for exact, unqualified matches only. [King Arthur Baking’s chart](https://www.kingarthurbaking.com/learn/ingredient-weight-chart) gives 120 g per US cup of all-purpose flour, 198 g for granulated white sugar and 28 g per quarter cup of cornstarch. Preparation notes disable these estimates. Generic cups and spoons have no assumed convention. Weight and volume factors follow [NIST Handbook 130](https://www.nist.gov/system/files/documents/2025/12/23/2026_HB130-IV_A_UPLR-20251215.pdf#page=42).
- This project uses React Router, Vite, Tailwind, Hono and Cloudflare Workers. Fraunces and DM Sans are self-hosted via Fontsource. Font licences are in public/.
