# Mise

A mobile recipe reader, editor and kitchen print view. The public demo uses a 220 g noodle batch cooked in two pans. Select **Import** for the ChatGPT prompt, JSON example or manual entry. The machine-readable schema is served at `/api/schema/v1`.

## Local setup

Use Node 24 and npm. Run `npm ci`, then `npm run build` and `npm test`. A clean build without the private SDK supports anonymous use. Copy `wrangler.example.jsonc` to ignored `wrangler.jsonc` and configure your own D1 database and Worker names. Use `npx wrangler d1 migrations apply DB --local` followed by `npm run preview` to serve the build. For UI development, keep that running on port 8787 and start `npm run dev` in another terminal.

For account features, run `npm run identity -- <path-to-authorized-x-auth-v1-checkout>` and rebuild. The preparation script reads only two SDK files at the pinned revision into ignored storage. Configure the exact HTTPS APP_ORIGIN with the registered /auth/callback, ISSUER, CLIENT_ID, CLIENT_SECRET and a separate SESSION_SECRET. Use ignored .dev.vars for a separate local registration. Keep provider and deployment credentials out of the client. No vision service is required.

The local browser test requires the pinned SDK and Chromium. Run `npx playwright install chromium` or set CHROME_PATH to an installed Chromium executable, then `npm run test:browser` after building. It uses disposable local test identities and SQLite. The ownership test skips without the SDK.

## Deployment

Configure the DB binding, custom domain route with custom_domain enabled, and Worker secrets for the five identity settings. Scope Cloudflare credentials to the deployment process. Check the target and pending migrations. Run `npx wrangler d1 migrations apply DB --remote` and `npm run deploy` only for an approved release. Verify /api/health, /api/session, a real browser login and public reads. For a compatible schema, use Wrangler rollback with the previous verified Worker version. Rolling back a Worker does not reverse D1 writes.

## First review limits

- Imports stay in the tab until explicitly saved. A sign-in initiated from an unsaved preview uses session storage for that redirect. Saved drafts and published snapshots are independent. New drafts are limited to 100 per account. Public links stay live after editing. There is no unpublish control yet.
- Step amounts use {ingredient-id} placeholders. Times and temperatures stay in the step text. An author needs to check free text for any quantities entered literally.
- Reader unit choices persist locally on public recipes. The scaling control uses original units. No ingredient density conversions, account preference sync, or hosted image processing. Weight and volume factors follow [NIST Handbook 130](https://www.nist.gov/system/files/documents/2025/12/23/2026_HB130-IV_A_UPLR-20251215.pdf#page=42).
- This project uses React Router, Vite, Tailwind, Hono and Cloudflare Workers. Fraunces and DM Sans are self-hosted via Fontsource. Font licences are in public/.
