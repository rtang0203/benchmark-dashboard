import Link from "next/link";
import { requestReset } from "@/app/auth/actions";

function AuthBrand() {
  return (
    <div className="flex items-center gap-3">
      <div className="w-7 h-7 rounded bg-accent flex items-center justify-center text-slate-950 font-bold text-sm">
        B
      </div>
      <div>
        <div className="font-semibold text-slate-100 leading-tight">Benchmark</div>
        <div className="text-[10px] text-slate-500 uppercase tracking-widest">Medspa Intelligence</div>
      </div>
    </div>
  );
}

export default async function ResetPage({
  searchParams,
}: {
  searchParams: Promise<{ sent?: string }>;
}) {
  const { sent } = await searchParams;

  return (
    <main className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-800 rounded-md p-6 w-full max-w-sm space-y-6">
        <AuthBrand />
        <form action={requestReset} className="space-y-4">
          {sent === "1" && <p className="text-sm text-slate-300">Check your email for a password reset link.</p>}
          <div className="space-y-2">
            <label htmlFor="email" className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              Email
            </label>
            <input
              id="email"
              name="email"
              type="email"
              required
              autoComplete="email"
              className="w-full bg-slate-800 border border-slate-700 text-slate-200 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-accent"
            />
          </div>
          <button type="submit" className="w-full bg-accent text-slate-950 rounded-md py-2 text-sm font-medium hover:opacity-90">
            Send reset link
          </button>
        </form>
        <Link href="/login" className="block text-sm text-slate-400 hover:text-slate-200">
          Back to sign in
        </Link>
      </div>
    </main>
  );
}
