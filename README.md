# Mise

A mobile cookbook, recipe editor and kitchen print view. The Mise wordmark returns to the library. Switch between My recipes and Public recipes, start with New recipe, or choose Import from the profile dropdown. The machine-readable schema is served at `/api/schema/v1`.

## Interface conventions

- Keep the site free of modal dialogs. Use inline controls for adjustments and separate pages for creation, editing and import. Check 320 px phones, short landscape screens, touch targets and keyboard focus around the fixed cooking footer.
- In Cook mode, the active step is the first incomplete step. Gold marks the active step, burnt orange marks completed steps and tan marks a preview. The dashed outline follows the step in view. Done marks only the viewed step and returns to the first incomplete step. Undo reopens a completed step. Progress stays in the current recipe view until a reload or navigation away.

## Local setup

Use Node 24 and npm. Run `npm ci`, then `npm run build` and `npm test`. A clean build without the private SDK supports anonymous use. Copy `wrangler.example.jsonc` to ignored `wrangler.jsonc` and configure your own D1 database and Worker names. Use `npx wrangler d1 migrations apply DB --local` followed by `npm run preview` to serve the build. For UI development, keep that running on port 8787 and start `npm run dev` in another terminal.

For account features, run `npm run identity -- <path-to-authorized-x-auth-v1-checkout>` and rebuild. The preparation script reads only two SDK files at the pinned revision into ignored storage. Configure the exact HTTPS APP_ORIGIN with the registered /auth/callback, ISSUER, CLIENT_ID, CLIENT_SECRET and a separate SESSION_SECRET. Use ignored .dev.vars for a separate local registration. Keep provider and deployment credentials out of the client. No vision service is required.

The local browser test requires the pinned SDK and Chromium. Run `npx playwright install chromium` or set CHROME_PATH to an installed Chromium executable, then `npm run test:browser` after building. It uses disposable local test identities and SQLite. The ownership test skips without the SDK.

## Deployment

Configure the DB binding, custom domain route with custom_domain enabled, and Worker secrets for the five identity settings. Scope Cloudflare credentials to the deployment process. Check the target and pending migrations. Run `npx wrangler d1 migrations apply DB --remote` and `npm run deploy` only for an approved release. Verify /api/health, /api/session, a real browser login and public reads. For a compatible schema, use Wrangler rollback with the previous verified Worker version. Rolling back a Worker does not reverse D1 writes. After migration 0004, deploy only versions that filter on publication visibility. Older versions could show hidden recipes.

## Library and sharing

- Public author pages use opaque IDs rather than account identifiers. My profile sets a single display name across existing and future public recipes. Optional sample data in `examples/demo.sql` creates two fictional author profiles and three recipes. The sample profiles have no sign-in credentials. Apply only once after migrations on an empty demo database.
- Share copies `/r/<id>`. The optional title in `/r/<id>-<title>` is cosmetic. Only the stable ID is used for lookup. Publication lists a snapshot with a public byline and any source URL. Sharing a draft link does not grant access. Unsaved preview paths are local to the tab.
- A signed-in copy creates an independent private recipe. Hearts are reversible and counted once per account. Signed-in readers save units per recipe in D1. Guest preferences on public recipes stay in local storage. Tap an ingredient amount to scale by that ingredient or change the display unit. In Cook mode only unit changes are available.

## Review limits

- Imports stay in the tab until explicitly saved. A sign-in initiated from an unsaved preview uses session storage for that redirect. Saved drafts and published snapshots are independent. New drafts are limited to 100 per account. Public links stay live after editing until the owner confirms Update public version or switches to Private. Public restores the same link with the current content after inline confirmation. Independent copies remain with their owners.
- New recipe and Edit share the recipe layout. Choose an exact amount, a decimal range, or a qualitative quantity. The unit dropdown preserves unfamiliar units on imported recipes. Only steps can specify some or remaining.
- Step amounts use {ingredient-id} placeholders. Times and temperatures stay in the step text. An author needs to check free text for any quantities entered literally.
- Adjust uses the original recipe units. Inline controls use the selected display unit. There are no ingredient density conversions or hosted image processing. Weight and volume factors follow [NIST Handbook 130](https://www.nist.gov/system/files/documents/2025/12/23/2026_HB130-IV_A_UPLR-20251215.pdf#page=42).
- This project uses React Router, Vite, Tailwind, Hono and Cloudflare Workers. Fraunces and DM Sans are self-hosted via Fontsource. Font licences are in public/.
