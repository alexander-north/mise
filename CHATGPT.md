# Mise in ChatGPT

The prototype uses the [OpenAI plugin protocol](https://developers.openai.com/plugins/build/app-quickstart) and the MIT-licensed TypeScript MCP SDK. The Worker serves Streamable HTTP at `/api/mcp`. ChatGPT hosts a small [MCP Apps recipe card](https://developers.openai.com/plugins/build/chatgpt-ui) and can call the same tools as the card. Changing the batch updates the ingredients, step quantities and the selection sent back to the conversation. A separate Mise browser tab keeps its own view. Saved changes appear there when you reopen the draft.

## Try it locally

Use Node 24, install dependencies and build as in the README. To try public tools in a local Worker with a disposable local database, run

```sh
npx wrangler d1 migrations apply DB --local --config wrangler.example.jsonc
npx wrangler dev --local --config wrangler.example.jsonc --var MISE_MCP:public
```

Connect a Streamable HTTP client to `http://127.0.0.1:8787/api/mcp`. Use a server-side client without a browser Origin header. Keep local development separate from production bindings and secrets.

| Request | Tool and example arguments |
| --- | --- |
| Find Pad Thai | `search_recipes` with `{"query":"tamarind"}` |
| Use my 115 g of noodles | `preview_recipe` with `{"id":"mise004","onHand":{"ingredient":"noodles","amount":115,"unit":"g"}}` |
| Make half the original batch | `preview_recipe` with `{"id":"mise004","multiplier":0.5}` |
| Save that half batch privately | `save_recipe_copy` with `{"from":"public","id":"mise004","revision":1,"multiplier":0.5}` |
| Find or reopen my copy | `search_my_recipes` then `preview_my_recipe` with the returned draft ID |
| Rename my copy | `update_recipe` with the draft ID, its current revision and `changes` set to `{"title":"Weeknight noodles"}` |

The final three rows need linked mode. A multiplier always refers to the saved batch. Alternatively, supply a target yield or one exact ingredient amount in its source unit. Fixed quantities stay fixed. The tool flags fractional whole items and preserves quantities written literally in the instructions. Changes replace the supplied top-level fields, including whole arrays, before scaling. The normal recipe validator checks allocations and size. Recipes outside the storage limits after scaling are rejected even in preview.

In linked mode, **Save a private copy** on the card saves the displayed batch as a new draft. Its current multiplier and source revision travel together. The card then displays the new draft at its own original size. Ask in chat to update an existing draft. A separate website tab will see changes after reopening the draft.

Run `npm test`, `npm run test:limits` and `npm run test:browser`. Tests use an SDK client, local signed tokens, a simulated key endpoint, disposable databases and a sandboxed browser host. Set `MISE_CARD_PREVIEW` to an unused HTML file path for the browser test to export an offline example. Its three batch sizes use recorded Worker responses. These checks do not exercise ChatGPT or a deployed identity provider.

## Verify with XAuth locally

Use a trusted local [XAuth](https://github.com/alexander-north/x-auth) checkout with delegated OAuth and sample reviewer support, with its dependencies installed. The integration test imports that checkout's fixture and issuer code. It bundles Mise into a local Cloudflare runtime and routes outbound requests to the fixture. Both databases and identities are disposable. It requires no real credentials, callback or ChatGPT connection.

```powershell
$env:XAUTH_CHECKOUT = (Resolve-Path '../x-auth').Path
npm run test:xauth
npm run test:plugin
```

The test signs in through Mise's website, verifies a browser cookie cannot authorize a tool, grants read access, requests additional write permission, saves a private copy and rotates the credentials. It verifies that edits work in both directions and revocation leaves the website signed in. The package test builds and inspects both ZIP variants without uploading them.

## Configure linked mode

1. Use an HTTPS Mise origin, e.g. `https://cookbook.example.com`. Set the website's normal `APP_ORIGIN`, `ISSUER` including `/api/auth`, `CLIENT_ID`, `CLIENT_SECRET` and `SESSION_SECRET` in the appropriate environment. Use a separate issuer origin.
2. The XAuth operator adds a resource to the issuer's private `DELEGATED_APIS` list, linked to this website's existing client. The example values below are synthetic.

```json
{
  "name": "Mise",
  "resource": "https://cookbook.example.com/api/mcp",
  "websiteClientId": "example-website-client",
  "permissions": {
    "recipes.read": "Read your private recipes",
    "recipes.write": "Save private copies and edit your drafts"
  }
}
```

3. In XAuth Operations → API connections, register a dedicated predefined client for the resource with both permissions and the exact callback supplied by the host. Enable renewal with explicit offline consent. Use the agreed client authentication method. Keep any client secret in the host's secure settings. The callback, credentials and live configuration stay out of the repository and issue tracker.
4. Set `MCP_CLIENT_ID` to that new ID and `MISE_MCP` to `linked` on Mise. If the directory has a separate registration for this resource, add its exact ID in `MCP_DIRECTORY_CLIENT_ID`. Both clients must be distinct from the website and each other. Keep `MISE_SCANS=disabled`. Copy the `assets.run_worker_first` routes from the example so `/.well-known/oauth-protected-resource/api/mcp` reaches the Worker. Missing or disabled `MISE_MCP` returns 404. `public` exposes only the two public tools. Return to `public` or `disabled` to remove private access.
5. Confirm the public URL, discovered resource, authorization request, exchange and token audience all use the same exact HTTPS URI ending in `/api/mcp`.

## Access and data

Deploy XAuth's account classification before setting `MCP_DIRECTORY_CLIENT_ID`. Once configured, every active delegation status response must identify a `user` or `reviewer`. The issuer's reserved reviewer subject format, the reviewer status and the directory client must all match. With only the original client configured, Mise can still use the earlier issuer for ordinary accounts. It never accepts a reviewer through that client.

Reviewers see the same public catalogue, previews and copy sources as any cook. Their shared sample account has its own drafts and quota under the verified issuer and subject. Use only sample data in that account. The reviewer sign-in issues no website session. Keep account setup and private review instructions out of the plugin archive.

Mise pins OAuth discovery, JWKS and the status endpoint to the website's configured XAuth issuer. It validates RS256 JWT access tokens with a maximum lifetime of five minutes, the exact audience, dedicated client and the website's issuer/subject pair. Every private call requires a fresh positive grant check before database access. The Worker sends only the bearer credential and resource to XAuth for that check. It rejects redirects and fails closed on outages. Invalid credentials produce a 401 challenge, missing permission a 403 challenge, and status outages a 503. The tool result also carries the [ChatGPT authentication challenge](https://developers.openai.com/plugins/build/auth).

Private reads need `recipes.read`. Copies and edits need both `recipes.read` and `recipes.write`. The host requests `offline_access` for renewal and handles refresh token rotation. This grants no recipe permissions. Website logout alone leaves approved offline access intact. Revoke the connection in XAuth under My account → API connections.

Search results and recipe documents, including any source URL, enter the conversation. The card makes no external requests. Account identifiers and credentials stay out of tool results. Every MCP request uses the read pool. Writes also consume the write, account and daily quotas. Updates require the current revision. Copies are independent insertions. Check the library after a lost response before retrying a copy. Publishing, deletion, profile changes and photo extraction stay outside MCP.

## Build a plugin ZIP

Use PowerShell 7 and new output paths. These commands only create files locally. The default origin is the Mise hostname in `plugins/mise`. Override it for a separate staging installation.

```powershell
./scripts/package-plugin.ps1 -Destination ../Mise-public.zip
./scripts/package-plugin.ps1 -Destination ../Mise-linked.zip -AppOrigin https://cookbook.example.com -Issuer https://auth.example.com/api/auth -ClientId example-assistant -TokenAuthMethod none
```

The [portable MCP schema](https://agent-plugins.org/schemas/1.0.0/mcp.schema.json) excludes per-server extensions. The script adds the [OpenAI authentication declaration](https://developers.openai.com/plugins/build/plugins) when building the ZIP. Both variants include the existing Mise mark. The linked package uses mixed authentication with read and offline access as base scopes. Writes also require a grant containing `recipes.write`. The script accepts `none`, `client_secret_basic` or `client_secret_post`. Match the actual registration. Never pass a secret as the client ID.

## Before publication

Follow the [directory checklist and walkthrough](plugins/REVIEW.md). Confirm the actual grant shown by the host. Required tool scopes determine authorization, while the host decides which permissions to request together.

- On an approved HTTPS environment, verify anonymous search, the card, interactive scaling, declined consent, a separate account, concurrent edits and unchanged published snapshots. Confirm ChatGPT requests the intended scopes, renews after five minutes, and stops accessing private data immediately after withdrawal. Check Worker CPU and shared-IP throttling under real host traffic.
- Review the five positive and three negative cases in `plugins/linked-review.json` and record a walkthrough in the real host. Complete the verified publisher, category, support, privacy and terms URLs and reviewer access. The public-only ZIP omits the private workflow review cases.
- Follow the [submission guide](https://developers.openai.com/plugins/deploy/submission) for domain verification, review and separate publication. Recheck the exact callback for each environment. Keep private credentials in the secure dashboard only.
