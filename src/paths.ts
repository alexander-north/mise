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
// Eight-character aliases separate the four original examples from the
// nine-character database IDs. Their old addresses remain valid.
const aliases = new Map([
  [demoId, "a791ff5f"],
  ["junemiso1", "06cc4d3b"],
  ["junepear2", "3f826941"],
  ["nicobean3", "010e7e74"],
]);
const originals = new Map(Array.from(aliases, ([key, id]) => [id, key]));
export const publicLink = (id: string) => "/r/" + (aliases.get(id) ?? id);
export const originalId = (id: string) => originals.get(id) ?? id;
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
  return (
    (kind === "r" ? publicLink(id) : "/" + kind + "/" + id) +
    "-" +
    (name || "recipe")
  );
}
export function pathId(value: string) {
  return value.match(
    /^(?:[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}|[a-z0-9]{7,9})(?=$|-[a-z0-9-]+$)/,
  )?.[0];
}
