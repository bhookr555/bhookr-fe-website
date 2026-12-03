// Checks that the Supabase docstore functions behave like Firestore set / merge / update.
//
//   node scripts/firestore-migration/selftest.mjs
//
// Uses one temporary row (app_metadata/__docstore_selftest__) and removes it at the end.
// Does not touch Firestore or any real data. Run after the SQL migration is applied.
import { supabase, sameJson } from "./_supabase.mjs";

const TABLE = "app_metadata";
const ID = "__docstore_selftest__";
let failures = 0;

async function write(data, mode) {
  const { data: out, error } = await supabase.rpc("docstore_write", { p_table: TABLE, p_id: ID, p_data: data, p_mode: mode });
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  return out;
}
function check(name, actual, expected) {
  const ok = sameJson(actual, expected);
  if (!ok) failures++;
  console.log(`${ok ? "✓" : "✗"} ${name}${ok ? "" : `\n    expected ${JSON.stringify(expected)}\n    got      ${JSON.stringify(actual)}`}`);
}

try {
  await supabase.from(TABLE).delete().eq("id", ID);

  // update() on a missing document must fail with not-found
  try {
    await write({ a: 1 }, "update");
    check("update on missing doc throws", "no error", "P0002");
  } catch (e) {
    check("update on missing doc throws", e.code, "P0002");
  }

  check("set creates", await write({ a: 1, nested: { x: 1, y: 2 }, list: [1, 2] }, "set"),
    { a: 1, nested: { x: 1, y: 2 }, list: [1, 2] });

  check("merge deep-merges maps, replaces arrays", await write({ nested: { y: 3, z: 4 }, list: [9], b: true }, "merge"),
    { a: 1, nested: { x: 1, y: 3, z: 4 }, list: [9], b: true });

  check("update replaces a top-level map whole", await write({ nested: { only: 1 } }, "update"),
    { a: 1, nested: { only: 1 }, list: [9], b: true });

  check("update with dotted key sets only that nested field", await write({ "nested.deep.k": "v", "fresh.path": 5 }, "update"),
    { a: 1, nested: { only: 1, deep: { k: "v" } }, list: [9], b: true, fresh: { path: 5 } });

  check("set replaces the whole document", await write({ c: null }, "set"), { c: null });

  // Disallowed table must be rejected
  const { error: badTable } = await supabase.rpc("docstore_write", { p_table: "leads", p_id: "x", p_data: {}, p_mode: "set" });
  check("non-allow-listed table rejected", Boolean(badTable), true);

  // Invoice counter: only tested while it does not exist yet (before the data import),
  // so a live counter is never changed by this test.
  const { data: before } = await supabase.from(TABLE).select("id").eq("id", "invoice_counter").maybeSingle();
  if (before) {
    console.log("- invoice counter test skipped (real counter exists; not touching it)");
  } else {
    try {
      const { data: n1, error: e1 } = await supabase.rpc("next_invoice_number", { p_set: null });
      if (e1) throw new Error(e1.message);
      check("invoice counter starts at 571", Number(n1), 571);
      const { data: n2 } = await supabase.rpc("next_invoice_number", { p_set: 1 });
      check("custom lower number does not move counter back", Number(n2), 571);
      const { data: n3 } = await supabase.rpc("next_invoice_number", { p_set: 600 });
      check("custom higher number raises counter", Number(n3), 600);
    } finally {
      await supabase.from(TABLE).delete().eq("id", "invoice_counter");
    }
  }
} catch (e) {
  failures++;
  console.error("✗ self-test crashed:", e.message);
} finally {
  await supabase.from(TABLE).delete().eq("id", ID);
}

console.log(failures ? `\n${failures} check(s) failed` : "\nAll docstore checks passed");
process.exit(failures ? 1 : 0);
