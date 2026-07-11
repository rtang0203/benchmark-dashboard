import { NextResponse } from "next/server";
import { assertAdmin, requireCurrentProfile } from "@/lib/data";
import { createServiceClient } from "@/lib/supabase/service";

export async function GET(_request: Request, { params }: { params: Promise<{ snapshotId: string }> }) {
  const profile = await requireCurrentProfile();
  assertAdmin(profile);
  const { snapshotId } = await params;
  const supabase = createServiceClient();
  const { data: snapshot, error } = await supabase
    .from("competitor_snapshots")
    .select("raw_ref")
    .eq("id", snapshotId)
    .eq("kind", "website")
    .single();
  if (error || !snapshot?.raw_ref) return new NextResponse("Archive not found", { status: 404 });
  const { data: signed, error: signedError } = await supabase.storage
    .from("competitor-crawl-archive")
    .createSignedUrl(snapshot.raw_ref, 300);
  if (signedError || !signed?.signedUrl) return new NextResponse("Archive unavailable", { status: 404 });
  return NextResponse.redirect(signed.signedUrl);
}
