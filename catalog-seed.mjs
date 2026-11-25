import { readFile } from "node:fs/promises";

const batchSize = 40;

export async function seedPublicCatalog(catalog) {
  const reference = new URL("./public-catalog-seed.json", import.meta.url);
  const teams = JSON.parse(await readFile(reference, "utf8"));
  const existing = new Set((await catalog.read()).map(({ id }) => id));
  const missing = teams.filter(({ id }) => !existing.has(id));
  for (let index = 0; index < missing.length; index += batchSize) {
    const batch = missing.slice(index, index + batchSize);
    if (await catalog.addMany(batch)) continue;
    // A parallel start can have inserted some or all of this batch.
    const present = new Set((await catalog.read()).map(({ id }) => id));
    const remaining = batch.filter(({ id }) => !present.has(id));
    if (remaining.length && !await catalog.addMany(remaining)) {
      const latest = new Set((await catalog.read()).map(({ id }) => id));
      if (remaining.some(({ id }) => !latest.has(id))) throw new Error("Could not finish initializing the public team catalog.");
    }
  }
}
