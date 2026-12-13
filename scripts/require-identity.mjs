import { existsSync } from "node:fs";
if (!existsSync("worker/.sdk/cookies.ts"))
  throw Error("Install the pinned x-auth SDK before deploying. See README.md.");
