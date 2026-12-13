export const demoId = "mise004";
export const demoByline = "Mise test kitchen";
export function shortId() {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  let id = "";
  while (id.length < 9) {
    for (const b of crypto.getRandomValues(new Uint8Array(12))) {
      if (b < 252) id += alphabet[b % 36];
      if (id.length === 9) break;
    }
  }
  return id;
}
export function recipePath(
  kind: "r" | "draft" | "preview",
  id: string,
  title: string,
) {
  const name = title
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 70)
    .replace(/^-+|-+$/g, "");
  return "/" + kind + "/" + id + "-" + (name || "recipe");
}
export function pathId(value: string) {
  return value.match(
    /^(?:[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}|[a-z0-9]{7,9})(?=$|-[a-z0-9-]+$)/,
  )?.[0];
}
