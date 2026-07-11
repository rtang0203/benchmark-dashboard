import { config } from "dotenv";
config({ path: ".env.local" });
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "crypto";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY.");
const supabase = createClient(url, key, { auth: { persistSession: false } });
const assert = (condition: unknown, message: string) => { if (!condition) throw new Error(message); };

async function main() {
  const slug = `market-intel-${randomUUID().slice(0, 8)}`;
  const tenant = await supabase.from("tenants").insert({ slug, name: "Market Intel Fixture", tier: "clarity" }).select("id").single<{ id: string }>();
  if (tenant.error || !tenant.data) throw new Error(tenant.error?.message ?? "tenant insert failed");
  const tenantId = tenant.data.id;
  try {
    await supabase.from("tenant_secrets").insert({ tenant_id: tenantId, patient_salt: randomUUID() }).throwOnError();
    const competitors = await supabase.from("competitors").insert([
      { name: "Tracked Fixture", place_id: `tracked-${slug}`, website: "https://tracked.example" },
      { name: "Untracked Fixture", place_id: `untracked-${slug}`, website: "https://untracked.example" },
    ]).select("id, name").throwOnError();
    const tracked = competitors.data![0];
    const untracked = competitors.data![1];
    await supabase.from("tenant_competitors").insert([{ tenant_id: tenantId, competitor_id: tracked.id, tracked: true }, { tenant_id: tenantId, competitor_id: untracked.id, tracked: false }]).throwOnError();
    const run = await supabase.from("competitor_crawl_runs").insert({ competitor_id: tracked.id, status: "complete", completed_at: new Date().toISOString(), pages_attempted: 1, pages_succeeded: 1 }).select("id").single<{ id: string }>();
    if (run.error || !run.data) throw new Error(run.error?.message ?? "crawl run failed");
    const snapshot = await supabase.from("competitor_snapshots").insert({ competitor_id: tracked.id, crawl_run_id: run.data.id, captured_at: new Date().toISOString(), kind: "website", payload: {} }).select("id").single<{ id: string }>();
    if (snapshot.error || !snapshot.data) throw new Error(snapshot.error?.message ?? "snapshot failed");
    const base = { crawl_run_id: run.data.id, snapshot_id: snapshot.data.id, competitor_id: tracked.id, offering_key: "service:botox:base:unit:0", offering_type: "service", display_name: "Botox", price_type: "fixed", amount_min_minor: 1200, currency: "USD", price_unit: "unit", price_display: "$12", source_url: "https://tracked.example/pricing", evidence_text: "Botox $12 per unit", observed_at: new Date().toISOString(), source_fingerprint: randomUUID() };
    const pending = await supabase.from("competitor_offering_observations").insert(base).select("id").single<{ id: string }>();
    if (pending.error || !pending.data) throw new Error(pending.error?.message ?? "observation failed");
    await supabase.rpc("publish_competitor_observation", { p_observation_id: pending.data.id }).throwOnError();
    await supabase.rpc("publish_competitor_observation", { p_observation_id: pending.data.id }).throwOnError();
    const current = await supabase.from("competitor_current_offerings").select("id, is_fresh").eq("competitor_id", tracked.id);
    assert(current.data?.length === 1 && current.data[0].is_fresh, "published current offering missing or stale");
    const events = await supabase.from("market_events").select("id, event_type").eq("tenant_id", tenantId);
    assert(events.data?.length === 1 && events.data[0].event_type === "competitor_offering_added", "event dedupe failed");
    const changed = await supabase.from("competitor_offering_observations").insert({ ...base, amount_min_minor: 1400, price_display: "$14", evidence_text: "Botox $14 per unit", source_fingerprint: randomUUID() }).select("id").single<{ id: string }>();
    if (changed.error || !changed.data) throw new Error(changed.error?.message ?? "changed observation failed");
    await supabase.rpc("publish_competitor_observation", { p_observation_id: changed.data.id }).throwOnError();
    const changedEvents = await supabase.from("market_events").select("event_type").eq("tenant_id", tenantId).eq("event_type", "competitor_price_changed");
    assert(changedEvents.data?.length === 1, "price change event missing");
    console.log("market-intel-check passed");
  } finally { await supabase.from("tenants").delete().eq("id", tenantId); }
}
main().catch((error) => { console.error(error instanceof Error ? error.message : String(error)); process.exit(1); });
