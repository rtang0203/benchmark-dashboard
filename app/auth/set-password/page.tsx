import { redirect } from "next/navigation";
import { updatePassword } from "@/app/auth/actions";
import { createClient } from "@/lib/supabase/server";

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

export default async function SetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();

  if (!data?.claims) {
    redirect("/login");
  }

  const { error } = await searchParams;

  return (
    <main className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-800 rounded-md p-6 w-full max-w-sm space-y-6">
        <AuthBrand />
        <form action={updatePassword} className="space-y-4">
          {error && <p className="text-red-400 text-sm">{error}</p>}
          <div className="space-y-2">
            <label htmlFor="password" className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              New password
            </label>
            <input
              id="password"
              name="password"
              type="password"
              minLength={8}
              required
              autoComplete="new-password"
              className="w-full bg-slate-800 border border-slate-700 text-slate-200 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-accent"
            />
          </div>
          <button type="submit" className="w-full bg-accent text-slate-950 rounded-md py-2 text-sm font-medium hover:opacity-90">
            Set password
          </button>
        </form>
      </div>
    </main>
  );
}
