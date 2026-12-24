import { checkConfig } from "./check-config.ts";
import { existsSync, readFileSync } from "node:fs";
if (!existsSync("worker/.sdk/cookies.ts"))
  throw Error("Install the pinned x-auth SDK before deploying. See README.md.");

checkConfig(JSON.parse(readFileSync("wrangler.jsonc", "utf8")));
