export const SHARED_STANDARD = "ChatGPT Plus Shared Standard";
export const SHARED_LIGHT = "ChatGPT Plus Shared Light";

export const PACKAGE_MERGES = [
  {
    name: SHARED_STANDARD,
    aliases: [
      "ChatGPT Plus Shared (1)",
      "ChatGPT Plus Shared 1",
      "Shared (1)",
      "Shared 1",
      "Shared Standard",
    ],
    active: true,
  },
  {
    name: SHARED_LIGHT,
    aliases: [
      "ChatGPT Plus Shared Lite",
      "ChatGPT Plus Shared (2)",
      "ChatGPT Plus Shared 2",
      "Shared Lite",
      "Shared Light",
      "Shared (2)",
      "Shared 2",
    ],
    active: false,
  },
];

export function catalogName(value) {
  const name = String(value ?? "")
    .trim()
    .replace(/\s+/g, " ");
  const key = name.toLowerCase();
  const group = PACKAGE_MERGES.find((p) =>
    [p.name, ...p.aliases].some((alias) => alias.toLowerCase() === key),
  );
  return group?.name ?? name;
}

export function isPackageActive(name) {
  return catalogName(name) !== SHARED_LIGHT;
}
