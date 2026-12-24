import { readFileSync } from "node:fs";
import { checkConfig } from "./check-config.ts";

checkConfig(JSON.parse(readFileSync("wrangler.jsonc", "utf8")));
