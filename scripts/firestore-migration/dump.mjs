// Firestore -> local JSON dump. READ-ONLY: never writes to or deletes from Firestore.
//
//   node scripts/firestore-migration/dump.mjs [outDir]
//
// Default outDir: ../firestore-backup (outside the repo, because it holds customer data).
// - Every collection, every document, every subcollection (recursively).
// - One NDJSON file per collection path, written atomically when that collection is
//   complete, so an interrupted run (e.g. quota exhausted) resumes where it stopped.
// - Each line keeps the full document twice: `data` (plain JSON, timestamps as ISO
//   strings) and `raw` (type-tagged, lossless: timestamps keep nanoseconds, references,
//   geopoints and bytes keep their type).
import fs from "node:fs";
import path from "node:path";
import { FieldPath, Timestamp, GeoPoint, DocumentReference } from "firebase-admin/firestore";
import { db, projectId } from "./_firebase.mjs";

const OUT = path.resolve(process.argv[2] || path.join(process.cwd(), "..", "firestore-backup"));
const PAGE = 300;
fs.mkdirSync(OUT, { recursive: true });

const fileFor = (colPath) => path.join(OUT, colPath.replace(/\//g, "__") + ".ndjson");

function toRaw(v) {
  if (v === null || v === undefined) return v ?? null;
  if (v instanceof Timestamp) return { __fs: "timestamp", seconds: v.seconds, nanoseconds: v.nanoseconds, iso: v.toDate().toISOString() };
  if (v instanceof GeoPoint) return { __fs: "geopoint", latitude: v.latitude, longitude: v.longitude };
  if (v instanceof DocumentReference) return { __fs: "reference", path: v.path };
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) return { __fs: "bytes", base64: Buffer.from(v).toString("base64") };
  if (Array.isArray(v)) return v.map(toRaw);
  if (typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toRaw(x)]));
  if (typeof v === "number" && !Number.isFinite(v)) return { __fs: "number", value: String(v) }; // NaN / Infinity
  return v;
}

function toPlain(v) {
  if (v === null || v === undefined) return v ?? null;
  if (v instanceof Timestamp) return v.toDate().toISOString();
  if (v instanceof GeoPoint) return { latitude: v.latitude, longitude: v.longitude };
  if (v instanceof DocumentReference) return v.path;
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) return Buffer.from(v).toString("base64");
  if (Array.isArray(v)) return v.map(toPlain);
  if (typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toPlain(x)]));
  if (typeof v === "number" && !Number.isFinite(v)) return null;
  return v;
}

const manifest = { projectId, startedAt: new Date().toISOString(), collections: {} };
const manifestPath = path.join(OUT, "_manifest.json");
if (fs.existsSync(manifestPath)) Object.assign(manifest.collections, JSON.parse(fs.readFileSync(manifestPath, "utf8")).collections);
const saveManifest = () => fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

async function dumpCollection(col) {
  const colPath = col.path;
  const target = fileFor(colPath);
  let docIds = [];

  if (manifest.collections[colPath]?.complete && fs.existsSync(target)) {
    console.log(`= ${colPath}: already dumped (${manifest.collections[colPath].documents} docs), skipping`);
    docIds = manifest.collections[colPath].docIds || [];
  } else {
    const tmp = target + ".partial";
    const out = fs.createWriteStream(tmp);
    let last = null, n = 0;
    for (;;) {
      let q = col.orderBy(FieldPath.documentId()).limit(PAGE);
      if (last) q = q.startAfter(last);
      const snap = await q.get();
      for (const d of snap.docs) {
        const data = d.data();
        out.write(JSON.stringify({
          path: d.ref.path, collection: colPath, id: d.id,
          createTime: d.createTime?.toDate().toISOString() ?? null,
          updateTime: d.updateTime?.toDate().toISOString() ?? null,
          data: toPlain(data), raw: toRaw(data),
        }) + "\n");
        docIds.push(d.id);
        n++;
      }
      if (snap.size < PAGE) break;
      last = snap.docs[snap.docs.length - 1];
    }
    await new Promise((res, rej) => out.end((e) => (e ? rej(e) : res())));
    fs.renameSync(tmp, target);
    manifest.collections[colPath] = { documents: n, complete: true, file: path.basename(target), docIds };
    saveManifest();
    console.log(`✓ ${colPath}: ${n} docs`);
  }

  // Subcollections can hang off documents that have no data of their own ("missing" docs),
  // so walk every listed document reference, not only the documents we read.
  const refs = await col.listDocuments();
  const missing = refs.filter((r) => !docIds.includes(r.id)).map((r) => r.id);
  if (missing.length) {
    manifest.collections[colPath].parentOnlyDocIds = missing;
    saveManifest();
  }
  for (const ref of refs) {
    for (const sub of await ref.listCollections()) await dumpCollection(sub);
  }
}

console.log(`Project ${projectId} → ${OUT}`);
const top = await db.listCollections();
manifest.topLevel = top.map((c) => c.id);
saveManifest();
for (const col of top) await dumpCollection(col);
manifest.finishedAt = new Date().toISOString();
saveManifest();

const total = Object.values(manifest.collections).reduce((s, c) => s + c.documents, 0);
console.log(`\nDone: ${Object.keys(manifest.collections).length} collection paths, ${total} documents.`);
console.log(`Manifest: ${manifestPath}`);
