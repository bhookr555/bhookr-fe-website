// Read-only: lists every collection (incl. subcollections of sampled docs) with document counts.
// Uses count() aggregation, which costs ~1 read per 1000 documents.
import { db, projectId } from "./_firebase.mjs";

const top = await db.listCollections();
console.log(`Project: ${projectId}\nTop-level collections: ${top.length}\n`);
let total = 0;
for (const col of top) {
  const n = (await col.count().get()).data().count;
  total += n;
  // Subcollections: check every document reference (listDocuments costs no document reads)
  const refs = await col.listDocuments();
  const subs = new Map();
  for (const ref of refs) {
    for (const sc of await ref.listCollections()) {
      const c = (await sc.count().get()).data().count;
      subs.set(sc.id, (subs.get(sc.id) || 0) + c);
    }
  }
  const missing = refs.length - n; // docs that exist only as parents of subcollections
  console.log(`${col.id.padEnd(32)} ${String(n).padStart(7)} docs${missing > 0 ? `  (+${missing} empty parent docs)` : ""}`);
  for (const [k, v] of subs) { console.log(`   └ ${k.padEnd(28)} ${String(v).padStart(7)} docs`); total += v; }
}
console.log(`\nTotal documents: ${total}`);
