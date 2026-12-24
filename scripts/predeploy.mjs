import { readFileSync } from "node:fs";
import { checkConfig } from "./check-config.ts";

const config = JSON.parse(readFileSync("wrangler.jsonc", "utf8"));
checkConfig(config);
if (!config.limits)
  console.warn(
    "No CPU limit set. This is expected on Workers Free. On a paid plan, copy limits from wrangler.example.jsonc.",
  );
