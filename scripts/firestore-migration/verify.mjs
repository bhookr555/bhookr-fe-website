// Checks that every document in the Firestore dump exists in Supabase, unchanged.
//
//   node scripts/firestore-migration/verify.mjs [dumpDir]
//
// For each dumped document:
//   - firestore_archive row exists with identical data and firestore_raw
//   - for app collections: app-table row exists with the same id; its firestore_raw
//     must equal the dump (data may differ only if the app updated it since)
// Also checks per-collection counts in both directions. Exit code 1 on any mismatch.
import { supabase, TABLE_FOR, dumpDir, readDump, sameJson } from "./_supabase.mjs";

const { dir, manifest } = dumpDir(process.argv[2]);
const PAGE = 1000;

async function fetchAll(table, columns, filter) {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    let q = supabase.from(table).select(columns).order(table === "firestore_archive" ? "path" : "id").range(from, from + PAGE - 1);
    if (filter) q = filter(q);
    const { data, error } = await q;
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...data);
    if (data.length < PAGE) return rows;
  }
}

const problems = [];
const dumpCounts = {};
const byCollection = new Map();
for await (const { colPath, doc } of readDump(dir, manifest)) {
  dumpCounts[colPath] = (dumpCounts[colPath] || 0) + 1;
  if (!byCollection.has(colPath)) byCollection.set(colPath, []);
  byCollection.get(colPath).push(doc);
}

let checked = 0, appChanged = 0;
for (const [colPath, docs] of byCollection) {
  const archive = new Map(
    (await fetchAll("firestore_archive", "path, data, firestore_raw", (q) => q.eq("collection_path", colPath))).map((r) => [r.path, r])
  );
  const table = colPath.includes("/") ? null : TABLE_FOR[colPath];
  const app = table ? new Map((await fetchAll(table, "id, data, firestore_raw")).map((r) => [r.id, r])) : null;

  for (const doc of docs) {
    checked++;
    const a = archive.get(doc.path);
    if (!a) problems.push(`MISSING in firestore_archive: ${doc.path}`);
    else if (!sameJson(a.data, doc.data) || !sameJson(a.firestore_raw, doc.raw)) problems.push(`DIFFERENT in firestore_archive: ${doc.path}`);

    if (app) {
      const r = app.get(doc.id);
      if (!r) problems.push(`MISSING in ${table}: ${doc.id}`);
      else if (r.firestore_raw && !sameJson(r.firestore_raw, doc.raw)) problems.push(`DIFFERENT firestore_raw in ${table}: ${doc.id}`);
      else if (!r.firestore_raw) problems.push(`NO firestore_raw in ${table}: ${doc.id} (row was created by the app, not imported)`);
      else if (!sameJson(r.data, doc.data)) appChanged++; // updated by the app after import: expected after go-live
    }
  }
  const extra = archive.size - docs.length;
  console.log(`${colPath.padEnd(34)} dump ${String(docs.length).padStart(6)}  archive ${String(archive.size).padStart(6)}${table ? `  ${table} ${app.size}` : ""}${extra > 0 ? `  (+${extra} archive rows not in this dump)` : ""}`);
}

const manifestTotal = Object.values(manifest.collections).reduce((s, c) => s + c.documents, 0);
if (manifestTotal !== checked) problems.push(`Dump files hold ${checked} docs but the manifest says ${manifestTotal}`);

console.log(`\nChecked ${checked} documents across ${byCollection.size} collection paths.`);
if (appChanged) console.log(`${appChanged} app rows have newer data than the dump (changed by the app after import).`);
if (problems.length) {
  console.log(`\n✗ ${problems.length} problem(s):`);
  for (const p of problems.slice(0, 200)) console.log("  " + p);
  if (problems.length > 200) console.log(`  … and ${problems.length - 200} more`);
  process.exit(1);
}
console.log("✓ Every dumped document is in Supabase, unchanged.");
