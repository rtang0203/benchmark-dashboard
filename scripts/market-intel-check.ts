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
  const marker = randomUUID().slice(0, 8);
  const competitor = await supabase.from("competitors").insert({ name: `Market Intel Fixture ${marker}`, place_id: `market-intel-${marker}`, website: "https://fixture.example", updated_at: new Date().toISOString() }).select("id").single<{ id: string }>();
  if (competitor.error || !competitor.data) throw new Error(competitor.error?.message ?? "competitor insert failed");
  const competitorId = competitor.data.id;
  try {
    await supabase.from("competitor_markets").insert({ competitor_id: competitorId, metro: "Chicago, IL", metro_key: "chicago, il" }).throwOnError();
    const run = await supabase.from("competitor_crawl_runs").insert({ competitor_id: competitorId, status: "complete", completed_at: new Date().toISOString(), pages_attempted: 1, pages_succeeded: 1, errors: [] }).select("id").single<{ id: string }>();
    if (run.error || !run.data) throw new Error(run.error?.message ?? "crawl run failed");
    const page = await supabase.from("competitor_evidence_pages").insert({ crawl_run_id: run.data.id, competitor_id: competitorId, source_url: "https://fixture.example/pricing", final_url: "https://fixture.example/pricing", render_mode: "http", http_status: 200, content_sha256: randomUUID().replaceAll("-", ""), archive_path: `${competitorId}/${run.data.id}/fixture.html`, captured_at: new Date().toISOString() }).select("id").single<{ id: string }>();
    if (page.error || !page.data) throw new Error(page.error?.message ?? "evidence page failed");
    const base = { competitor_id: competitorId, evidence_page_id: page.data.id, offering_key: "service:botox:base:unit:0", offering_type: "service", display_name: "Botox", price_type: "fixed", amount_min_minor: 1200, currency: "USD", price_unit: "unit", price_display: "$12", source_url: "https://fixture.example/pricing", evidence_text: "Botox $12 per unit", first_published_at: new Date().toISOString(), last_seen_at: new Date().toISOString(), source_fingerprint: randomUUID() };
    const offering = await supabase.from("competitor_offerings").insert(base).select("id").single<{ id: string }>();
    if (offering.error || !offering.data) throw new Error(offering.error?.message ?? "offering insert failed");
    await supabase.from("competitor_events").insert({ competitor_id: competitorId, offering_id: offering.data.id, event_type: "competitor_offering_added", occurred_at: new Date().toISOString(), detail: { offering_key: base.offering_key }, source_fingerprint: `competitor_offering_added:${base.source_fingerprint}` }).throwOnError();
    const { first_published_at: firstPublishedAt, ...candidateBase } = base;
    void firstPublishedAt;
    const candidate = await supabase.from("competitor_offering_candidates").insert({ ...candidateBase, first_seen_at: new Date().toISOString(), price_display: "$14", amount_min_minor: 1400, source_fingerprint: randomUUID(), review_status: "pending" }).select("id").single<{ id: string }>();
    if (candidate.error || !candidate.data) throw new Error(candidate.error?.message ?? "candidate insert failed");
    await supabase.rpc("publish_competitor_candidate", { p_candidate_id: candidate.data.id }).throwOnError();
    const current = await supabase.from("competitor_offerings").select("price_display, last_seen_at").eq("competitor_id", competitorId).eq("offering_key", base.offering_key).single();
    assert(current.data?.price_display === "$14", "candidate approval did not update current offering");
    const events = await supabase.from("competitor_events").select("event_type").eq("competitor_id", competitorId);
    assert(events.data?.some((event) => event.event_type === "competitor_price_changed"), "global price change event missing");
    const markets = await supabase.from("competitor_markets").select("metro_key").eq("competitor_id", competitorId);
    assert(markets.data?.[0]?.metro_key === "chicago, il", "market membership missing");
    console.log("market-intel-check passed");
  } finally {
    await supabase.from("competitors").delete().eq("id", competitorId);
  }
}
main().catch((error) => { console.error(error instanceof Error ? error.message : String(error)); process.exit(1); });
