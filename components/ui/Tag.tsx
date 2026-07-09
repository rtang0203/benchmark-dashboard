import type { ReactNode } from "react";

type Variant = "ok" | "expiring" | "bad" | "review";

const classes: Record<Variant, string> = {
  ok: "bg-[#E4F1E9] text-[#1F7A4D] border-[#1F7A4D]/20",
  expiring: "bg-[#FBF1DC] text-[#B7791F] border-[#B7791F]/20",
  bad: "bg-[#F7E6E3] text-[#B03A2E] border-[#B03A2E]/20",
  review: "bg-[#EBF1F8] text-[#1C4E80] border-[#D5E0EC]",
};

export default function Tag({ children, variant = "review" }: { children: ReactNode; variant?: Variant }) {
  return (
    <span className={`inline-flex items-center text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-[9px] border ${classes[variant]}`}>
      {children}
    </span>
  );
}
