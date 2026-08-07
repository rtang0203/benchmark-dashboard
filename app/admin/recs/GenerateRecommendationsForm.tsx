"use client";

import { useActionState } from "react";
import {
  generateRecommendations,
  type GenerateRecommendationsState,
} from "@/app/admin/recs/actions";

const INITIAL_STATE: GenerateRecommendationsState = {
  status: "idle",
  message: "",
};

export default function GenerateRecommendationsForm({ tenantId }: { tenantId: string }) {
  const [state, formAction, pending] = useActionState(generateRecommendations, INITIAL_STATE);

  return (
    <section className="rounded-md border border-line bg-card p-4">
      <h2 className="section-title mb-3">Generate recommendations</h2>
      <p className="mb-3 text-sm text-ink-muted">
        Generate up to three aggregate-data drafts for admin review. Drafts stay unpublished.
      </p>
      <form action={formAction}>
        <input type="hidden" name="tenantId" value={tenantId} />
        <button
          type="submit"
          disabled={pending}
          className="rounded bg-[#1C4E80] px-3 py-2 text-white disabled:cursor-not-allowed disabled:opacity-60"
        >
          {pending ? "Generating..." : "Generate recommendations"}
        </button>
      </form>
      {state.message ? (
        <p
          aria-live="polite"
          className={`mt-3 text-sm ${state.status === "error" ? "text-neg" : "text-pos"}`}
        >
          {state.message}
        </p>
      ) : null}
    </section>
  );
}
