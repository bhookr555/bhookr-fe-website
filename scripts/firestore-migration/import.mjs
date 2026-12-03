// Firestore dump -> Supabase. Never touches Firestore.
//
//   node scripts/firestore-migration/import.mjs [dumpDir] [--overwrite]
//
// - Every document goes into firestore_archive (1:1 with the dump).
// - Documents of top-level collections the app uses also go into their app table
//   (see TABLE_FOR), keeping the Firestore document ID as `id`.
// - Default: insert only. Rows that already exist in Supabase are left alone, so
//   re-running is safe and never overwrites data the app wrote after the import.
// - --overwrite: replace existing rows with the dump (only for the final sync,
//   while the app is not writing).
import { supabase, TABLE_FOR, dumpDir, readDump, isoOrNull } from "./_supabase.mjs";

const args = process.argv.slice(2);
const overwrite = args.includes("--overwrite");
const { dir, manifest } = dumpDir(args.find((a) => !a.startsWith("--")));
const CHUNK = 200;

const buffers = new Map(); // table -> rows
const stats = {}; // table -> { sent }
let errors = 0;

async function flush(table, force = false) {
  const rows = buffers.get(table) || [];
  if (rows.length === 0 || (!force && rows.length < CHUNK)) return;
  buffers.set(table, []);
  const onConflict = table === "firestore_archive" ? "path" : "id";
  const { error } = await supabase.from(table).upsert(rows, { onConflict, ignoreDuplicates: !overwrite });
  if (error) {
    errors++;
    console.error(`✗ ${table}: ${error.message} (${rows.length} rows in this chunk)`);
    return;
  }
  (stats[table] ||= { sent: 0 }).sent += rows.length;
}

function push(table, row) {
  if (!buffers.has(table)) buffers.set(table, []);
  buffers.get(table).push(row);
}

console.log(`Importing ${dir} (${overwrite ? "OVERWRITE existing rows" : "insert missing rows only"})`);
const unmapped = new Set();

for await (const { colPath, doc } of readDump(dir, manifest)) {
  push("firestore_archive", {
    path: doc.path,
    collection_path: colPath,
    doc_id: doc.id,
    data: doc.data,
    firestore_raw: doc.raw,
    fs_create_time: doc.createTime,
    fs_update_time: doc.updateTime,
  });
  await flush("firestore_archive");

  const table = colPath.includes("/") ? null : TABLE_FOR[colPath];
  if (!table) {
    unmapped.add(colPath);
    continue;
  }
  const created = isoOrNull(doc.data?.createdAt) || doc.createTime || new Date().toISOString();
  const updated = isoOrNull(doc.data?.updatedAt) || doc.updateTime || created;
  push(table, { id: doc.id, data: doc.data, firestore_raw: doc.raw, created_at: created, updated_at: updated });
  await flush(table);
}
for (const table of buffers.keys()) await flush(table, true);

console.log("\nRows sent per table:");
for (const [t, s] of Object.entries(stats).sort()) console.log(`  ${t.padEnd(30)} ${s.sent}`);
if (unmapped.size) {
  console.log("\nCollections kept in firestore_archive only (the app does not use them):");
  for (const c of unmapped) console.log(`  ${c}`);
}
console.log(errors ? `\n${errors} chunk(s) failed. Fix the error and re-run; existing rows are skipped.` : "\nNo errors. Now run verify.mjs.");
process.exit(errors ? 1 : 0);
