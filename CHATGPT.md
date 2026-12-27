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

Run `npm test`, `npm run test:limits` and `npm run test:browser`. Tests use an SDK client, local signed tokens, a simulated key endpoint, disposable databases and a sandboxed browser host. Set `MISE_CARD_PREVIEW` to an unused HTML file path for the browser test to export an offline example. Its three batch sizes use recorded Worker responses. These checks do not exercise ChatGPT or a deployed identity provider.

## Access and data

- Missing or disabled `MISE_MCP` returns 404. `public` exposes only search and preview of visible snapshots and the bundled example. No model key, photo upload, or hosted extraction is involved.
- `linked` additionally requires HTTPS `APP_ORIGIN`, `ISSUER`, trusted `MCP_JWKS_URI` and a separate registered `MCP_CLIENT_ID`. Route `/.well-known/oauth-protected-resource/api/mcp` to the Worker as in the example configuration. The existing website continues to use its own client and cookie.
- **Provider work remains.** The local x-auth implementation currently offers identity scopes only. Before enabling linked mode, arrange [OAuth 2.1 with PKCE and resource binding](https://developers.openai.com/plugins/build/auth) for a dedicated client. Require explicit consent, discovery, the registered OpenAI callback and an RFC 9068 access token with the same issuer and user subject as the website. The audience must include the canonical HTTPS MCP endpoint. Verify that linking, expiry and revocation work with two real test accounts.
- Private reads require `recipes.read`. Copies and edits require both `recipes.read` and `recipes.write`. Only the token determines ownership. Recipe results include the document, including any source URL, in model-visible content. The card makes no external requests. Neither the linked account identifier nor credentials are included in tool results.
- Every envelope uses the read pool. Writes also consume the write, account and daily quotas. Publishing, deletion, profile changes and photo extraction are unavailable. Updates require the current revision. A copy is an independent insertion. After a lost response, check the library before trying again to avoid duplicates.

## From prototype to directory

1. First test public mode on an approved HTTPS staging deployment with its own database and limits. Set the app domain for the UI and confirm the real host accepts the card, shows both views, and carries a button selection into the next prompt. Measure Worker CPU and shared-IP throttling. No external deployment is needed for the local tests.
2. The draft in `plugins/mise` targets the existing Mise hostname. Confirm the endpoint is actually enabled before using that URL. Complete the verified publisher, listing category, support, privacy, terms, icon and review materials. Include realistic prompts and expected results.
3. For public-only mode, run `./scripts/package-public-plugin.ps1 -Destination ../Mise-public-draft.zip` in PowerShell with a new output path outside the source tree. The [portable MCP schema](https://agent-plugins.org/schemas/1.0.0/mcp.schema.json) rejects per-server extensions. The script adds the [OpenAI authentication declaration](https://developers.openai.com/plugins/deploy/submission) to the ZIP only. Include any new listing assets in the packaging script before submission.
4. For private tools, change the package to advertise write support and [mixed authentication](https://developers.openai.com/plugins/build/plugins) with the verified authorize and token URLs, provided client ID and required scopes. Keep secrets out of the ZIP. Test denied consent, stale edits, cross-account access and unchanged public snapshots in ChatGPT.
5. After approval to submit, upload the ZIP, verify the domain, check the discovered tools and annotations, resolve review findings and request review. Publication is a separate action after approval.
