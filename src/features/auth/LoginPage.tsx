import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "@/app/auth";

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? "/";

  const [username, setUsername] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!username.trim() || !pin) return;
    setBusy(true);
    setError(null);
    try {
      const u = await login(username.trim(), pin);
      if (u) {
        navigate(from, { replace: true });
      } else {
        setError("Username atau PIN salah");
        setPin("");
      }
    } catch {
      setError("Gagal masuk");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-100 p-4 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <form
        onSubmit={submit}
        className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-lg dark:border-slate-800 dark:bg-slate-900"
      >
        <p className="font-mono text-xs uppercase tracking-widest text-teal-700 dark:text-teal-400">
          POS v1
        </p>
        <h1 className="mb-1 mt-1 text-xl font-bold">Masuk</h1>
        <p className="mb-5 text-sm text-slate-500">
          Masukkan username dan PIN Anda.
        </p>

        <label className="mb-1 block text-xs font-medium text-slate-500">
          Username
        </label>
        <input
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoFocus
          autoComplete="username"
          placeholder="mis. kasir"
          className="mb-4 w-full rounded-xl border border-slate-300 bg-white px-4 py-3 outline-none focus:border-teal-600 dark:border-slate-700 dark:bg-slate-950"
        />

        <label className="mb-1 block text-xs font-medium text-slate-500">PIN</label>
        <input
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
          type="password"
          inputMode="numeric"
          autoComplete="current-password"
          placeholder="••••"
          className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 tracking-widest outline-none focus:border-teal-600 dark:border-slate-700 dark:bg-slate-950"
        />

        {error && (
          <p className="mt-3 text-center text-sm font-medium text-red-600 dark:text-red-400">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={busy || !username.trim() || !pin}
          className="mt-5 w-full rounded-xl bg-teal-700 py-3 text-base font-bold text-white hover:bg-teal-600 disabled:opacity-40"
        >
          {busy ? "Memeriksa…" : "Masuk"}
        </button>

        <p className="mt-5 text-center text-xs text-slate-400">
          Demo — superadmin: 4321 · owner: 1234 · admin: 1111 · kasir: 0000
        </p>
      </form>
    </main>
  );
}
