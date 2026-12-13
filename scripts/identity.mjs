// Only bundle SDK sources from the selected Git object. Never publish them.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
const revision = "6efdefcd9b74408e404274be92efe1b154fd59c8";
const root = "worker/.sdk";
mkdirSync(root, { recursive: true });
const checkout = process.argv[2];
if (checkout) {
  const repo = resolve(checkout).replaceAll("\\", "/");
  const files = ["cookies.ts", "index.ts"].map((name) => [
    name,
    execFileSync("git", [
      "-C",
      repo,
      "-c",
      "safe.directory=" + repo,
      "show",
      revision + ":packages/client/src/" + name,
    ]),
  ]);
  for (const [name, bytes] of files) writeFileSync(root + "/" + name, bytes);
  console.log("Pinned x-auth SDK ready");
} else if (!existsSync(root + "/index.ts")) {
  writeFileSync(
    root + "/index.ts",
    `export function createAuthClient(_env:unknown){
 return {
 async getSession(_r:Request):Promise<{issuer:string;sub:string;name?:string}|undefined>{return undefined},
 async handle(_r:Request){return new Response("Sign-in is unavailable.",{status:503})}
 }
}`,
  );
  console.log("Local preview only. No identity provider installed.");
}
