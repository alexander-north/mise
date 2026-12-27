// Exercise the actual MCP resource in a sandboxed iframe, with a small offline
// host standing in for ChatGPT. All three results come from the Worker.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import app from "../worker/index.ts";
import { guards } from "./guards.fixture.ts";

export async function checkRecipeCard(browser) {
  async function rpc(method, params) {
    const response = await app.request(
      "https://mise.invalid/api/mcp",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      },
      { ...guards(), MISE_MCP: "public" },
    );
    const { result } = await response.json();
    assert.ok(result && !result.isError);
    return result;
  }
  const { tools } = await rpc("tools/list", {});
  const uri = tools.find((t) => t.name === "preview_recipe")._meta.ui
    .resourceUri;
  const { contents } = await rpc("resources/read", { uri });
  const results = {};
  for (const multiplier of [0.5, 1, 2]) {
    results[multiplier] = await rpc("tools/call", {
      name: "preview_recipe",
      arguments: { id: "mise004", multiplier },
    });
  }
  const embed = (value) => JSON.stringify(value).replaceAll("<", "\\u003c");
  const html = `<!doctype html><html lang="en"><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Mise · offline plugin preview</title>
  <style>body{margin:0;background:#eee9df;color:#463729;font:14px system-ui}
  main{max-width:540px;margin:0 auto;padding:0 0 16px}
  p{padding:0 12px;text-align:center}iframe{display:block;width:100%;height:82vh;border:none;border-radius:16px}</style>
  <main><p>Mise · Offline preview · Try a batch size</p>
  <iframe title="Mise recipe" sandbox="allow-scripts"></iframe></main>
  <script>
  const frame=document.querySelector("iframe");
  const results=${embed(results)};
  const send=message=>frame.contentWindow.postMessage({jsonrpc:"2.0",...message},"*");
  window.addEventListener("message",e=>{
    if(e.source!==frame.contentWindow)return;
    const {method,id,params}=e.data;
    if(method==="ui/initialize")send({id,result:{protocolVersion:"2026-01-26"}});
    if(method==="ui/notifications/initialized")send({method:"ui/notifications/tool-result",params:results[1]});
    if(method==="tools/call" && params.name==="preview_recipe" && params.arguments.id==="mise004")
      send({id,result:results[params.arguments.multiplier]});
    if(method==="ui/update-model-context")document.body.dataset.multiplier=params.structuredContent.multiplier;
  });
  frame.srcdoc=${embed(contents[0].text)};
  </script></html>`;
  const page = await browser.newPage({ viewport: { width: 320, height: 720 } });
  page.setDefaultTimeout(4000);
  try {
    await page.setContent(html);
    const frame = page.frameLocator("iframe");
    await frame.getByText("220 g", { exact: true }).first().waitFor();
    const copy = frame.getByRole("button", { name: "Save a private copy" });
    assert.equal(await copy.count(), 0);
    await frame.getByRole("button", { name: "½×" }).click();
    await page.locator('body[data-multiplier="0.5"]').waitFor();
    assert.match(await frame.locator("li").first().innerText(), /110 g/);
    assert.ok(
      await frame
        .locator("body")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    );
    await frame.getByRole("button", { name: /Method/ }).click();
    assert.match(
      await frame.locator("section").innerText(),
      /110 g dry rice noodles/,
    );
    await frame.getByRole("button", { name: "2×" }).click();
    await page.locator('body[data-multiplier="2"]').waitFor();
    assert.match(
      await frame.locator("section").innerText(),
      /440 g dry rice noodles/,
    );
    if (process.env.MISE_CARD_PREVIEW)
      writeFileSync(process.env.MISE_CARD_PREVIEW, html);
    // Simulate a linked host. Never send a token into the sandbox.
    await page.evaluate(() => {
      window.addEventListener("message", (event) => {
        if (event.data?.params?.name === "save_recipe_copy") {
          document.body.dataset.copy = JSON.stringify(
            event.data.params.arguments,
          );
          document.body.dataset.request = event.data.id;
        }
      });
      send({
        method: "ui/notifications/tool-result",
        params: {
          ...results[0.5],
          _meta: { ...results[0.5]._meta, canCopy: true },
        },
      });
    });
    await copy.click();
    await page.locator("body[data-copy]").waitFor();
    assert.equal(await copy.isDisabled(), true);
    assert.deepEqual(
      JSON.parse(await page.locator("body").getAttribute("data-copy")),
      {
        id: "mise004",
        from: "public",
        multiplier: 0.5,
        revision: 1,
      },
    );
    await page.evaluate(() => {
      send({
        id: Number(document.body.dataset.request),
        result: {
          ...results[0.5],
          structuredContent: {
            ...results[0.5].structuredContent,
            from: "draft",
            id: "copy00001",
            saved: true,
            multiplier: 1,
          },
        },
      });
    });
    await frame.getByText(/Saved privately/).waitFor();
    assert.equal(await copy.count(), 0);
    assert.match(await frame.locator("li").first().innerText(), /110 g/);
    console.log(
      "MCP Apps recipe card, batch changes and model context passed at 320 px",
    );
  } finally {
    await page.close();
  }
}
