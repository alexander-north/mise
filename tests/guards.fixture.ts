import type { Guards } from "../worker/guards.ts";
export function guards(
  allow: (name: keyof Guards, key: string) => boolean = () => true,
): Guards {
  const limiter = (name: keyof Guards) => ({
    limit: async ({ key }: { key: string }) => ({ success: allow(name, key) }),
  });
  return {
    MISE_READ: limiter("MISE_READ"),
    MISE_AUTH: limiter("MISE_AUTH"),
    MISE_WRITE: limiter("MISE_WRITE"),
    MISE_ACCOUNT: limiter("MISE_ACCOUNT"),
    MISE_TOTAL: limiter("MISE_TOTAL"),
  };
}
