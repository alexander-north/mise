import { readFileSync } from "node:fs";

type Rule = {
  name: string;
  namespace_id: string;
  simple: { period: number; limit: number };
};
type Config = {
  assets?: { run_worker_first?: string[] | boolean };
  limits?: { cpu_ms: number };
  workers_dev?: boolean;
  vars?: Record<string, string>;
  ratelimits?: Rule[];
  observability?: {
    enabled: boolean;
    logs?: { enabled: boolean; invocation_logs: boolean };
  };
};
export function checkConfig(config: Config) {
  const expected: Config = JSON.parse(
    readFileSync("wrangler.example.jsonc", "utf8"),
  );
  const limits = config.ratelimits ?? [];
  const mode = config.vars?.MISE_MCP ?? "disabled";
  const routes = config.assets?.run_worker_first;
  if (
    config.vars?.OPENAI_APPS_CHALLENGE &&
    (/\s/.test(config.vars.OPENAI_APPS_CHALLENGE) ||
      (routes !== true &&
        (!Array.isArray(routes) ||
          !routes.includes("/.well-known/openai-apps-challenge"))))
  )
    throw Error("Check the exact OpenAI challenge and its Worker route.");
  if (
    !["disabled", "public", "linked"].includes(mode) ||
    (mode !== "disabled" &&
      routes !== true &&
      (!Array.isArray(routes) ||
        !routes.includes("/api/*") ||
        (mode === "linked" &&
          !routes.includes("/.well-known/oauth-protected-resource/api/mcp"))))
  ) {
    throw Error(
      "Check MISE_MCP and the Worker routes in wrangler.example.jsonc.",
    );
  }
  if (
    config.vars?.MISE_SCANS !== "disabled" ||
    config.workers_dev !== false ||
    // Workers Free rejects this setting and enforces a smaller limit itself.
    (config.limits !== undefined &&
      (!Number.isInteger(config.limits.cpu_ms) ||
        config.limits.cpu_ms <= 0 ||
        config.limits.cpu_ms > 30)) ||
    !config.observability?.enabled ||
    !config.observability.logs?.enabled ||
    config.observability.logs.invocation_logs !== false ||
    new Set(limits.map((l) => l.namespace_id)).size !== limits.length ||
    !expected.ratelimits?.every((rule) =>
      limits.some(
        (l) =>
          l.name === rule.name &&
          l.simple.period === 60 &&
          l.simple.limit > 0 &&
          l.simple.limit <= rule.simple.limit,
      ),
    )
  )
    throw Error(
      "Mise safety settings missing. Sync the guards from wrangler.example.jsonc before deployment.",
    );
}
