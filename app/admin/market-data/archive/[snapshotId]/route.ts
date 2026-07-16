import { NextResponse } from "next/server";
import { assertAdmin, requireCurrentProfile } from "@/lib/data";
import { createServiceClient } from "@/lib/supabase/service";

export async function GET(_request: Request, { params }: { params: Promise<{ snapshotId: string }> }) {
  const profile = await requireCurrentProfile();
  assertAdmin(profile);
  const { snapshotId: evidencePageId } = await params;
  const supabase = createServiceClient();
  const { data: evidencePage, error } = await supabase
    .from("competitor_evidence_pages")
    .select("archive_path")
    .eq("id", evidencePageId)
    .single();
  if (error || !evidencePage?.archive_path) return new NextResponse("Archive not found", { status: 404 });
  const { data: signed, error: signedError } = await supabase.storage
    .from("competitor-crawl-archive")
    .createSignedUrl(evidencePage.archive_path, 300);
  if (signedError || !signed?.signedUrl) return new NextResponse("Archive unavailable", { status: 404 });
  return NextResponse.redirect(signed.signedUrl);
}
