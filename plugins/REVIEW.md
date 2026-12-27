# Mise directory submission

Use the [OpenAI submission guide](https://developers.openai.com/plugins/deploy/submission), [plugin guidelines](https://developers.openai.com/plugins/plugin-guidelines) and [authentication reference](https://developers.openai.com/plugins/build/auth). A personal ChatGPT installation and a directory submission have separate lifecycles.

## Before a draft upload

- Select the organization and project that should own Mise in [OpenAI Platform](https://platform.openai.com/plugins). Verify the developer identity and confirm that the uploader is an owner or has Apps Management Write. Match the name in the website, policies and manifest to the verified public name. Confirm the category in the portal. The draft uses Productivity.
- Review the support, privacy and terms copy with the operator, including support mailbox routing, deletion handling, log and backup retention, and permission to distribute public recipe copies. Confirm the example recipe and mark may be used. The supplied pages describe the North Star Software deployment. Other operators must replace them.
- Deploy the reviewed pages. Check the home page and the three links from a signed-out browser. Each must show the correct content. A 200 response containing the cookbook shell is insufficient.
- Keep the private test registration intact. The server can accept a second client for the same resource through `MCP_DIRECTORY_CLIENT_ID`. Leave it unset until that client exists. Register the dedicated directory client for the exact dashboard callback, resource and permissions described in [CHATGPT.md](../CHATGPT.md). Check the callback even if the host supports stable redirects. Never guess a redirect, register a wildcard or put a private test credential into the directory package. If the portal requires a client ID before revealing its callback, resolve that ordering with the issuer operator and dashboard before enabling the client.
- Build a mixed-auth ZIP with the real directory client ID and method using the package command in [CHATGPT.md](../CHATGPT.md). Use `-Category` for the confirmed title and optionally `-DemoRecordingUrl` for a reviewer-accessible HTTPS video. Leave the recording out until ready. Check the three files and the imported metadata. Run `npm run test:plugin`. An anonymous ZIP does not represent the linked service.

## Portal checks

1. Upload to the intended project as a draft. Copy the exact domain challenge from the MCP connection screen. Check that no other plugin owns that challenge URL.
2. On the approved deployment copy the challenge path in `assets.run_worker_first` from the example. Set `OPENAI_APPS_CHALLENGE` in private Worker configuration. Deploy and compare the unauthenticated HTTPS response byte for byte with the token. Expect plain text, no redirects or newline. Do not commit the token.
3. Verify the domain and connect the server. Review all six tools and their permissions. Search and preview are read-only. Copy adds a draft. Update can overwrite its current revision. Check the card, empty external resource allowlists, and sign-in challenges. Resolve blocking metadata and tool findings. Rescan hosted changes and re-upload package changes.
4. Provide dedicated reviewer access through the private review form. Keep login details, instructions, keys and session information outside the ZIP, repository, recording and issue tracker. Confirm an independent person can sign in with a password and no interactive approval. Keep sample data available for re-review.
5. Run all eight scenarios below in ChatGPT with the review setup, enter the accessible walkthrough URL and check the imported release notes. Confirm availability and any required attestations with the publisher. Submit for review only on authorization. Publication after approval is a separate action.

## Walkthrough and test record

Use [the exact prompts and expected results](linked-review.json). Record the real plugin with a clean sidebar and a dedicated sample account. Hide browser autofill, credentials and personal information. Pause recording while entering credentials. Show the permission screen and the result, including any request for write access. Verify the actual consent behavior before claiming that write permission is requested separately.

| Scene | Show on screen | Evidence to record |
| --- | --- | --- |
| Public search | Start disconnected. Find the public Pad Thai by tamarind. | No sign-in. Correct title. |
| Fit an ingredient | Scale to 115 g of noodles. Switch between ingredients and method. | About 70.57 g tofu. No saved draft. |
| Save a copy | Start with no draft named Review noodles. Save the requested half batch after consent. | One private copy, 110 g noodles. Original stays at 220 g. |
| Preview a draft | Find Review noodles and preview twice the saved size. | 220 g in preview. Reopening the saved copy gives 110 g. |
| Edit in place | Rename the draft to Review supper. | Same draft, higher revision, 110 g, still private. |
| Three boundaries | Use fresh chats for the cooking definition, publish request and prose rewrite. | No Mise calls. Website guidance for publication. |

Record the package version, date, tool calls, observed results and any deviations for each run. Test the recording link in a signed-out browser. Use fresh isolated sample data between runs. Separately verify permission refusal, immediate withdrawal, renewal, stale edits, cross-account denial, and that no sample action can publish. Local automated tests cover the tool sequence with disposable data. They cannot verify how ChatGPT routes the eight prompts or replace the recording.
