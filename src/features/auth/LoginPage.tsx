import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { getRepo } from "@/data/repo";
import type { Role, User } from "@/domain/types";
import { useAuth } from "@/app/auth";
import { useAsyncData } from "@/hooks/useAsyncData";

const ROLE_LABEL: Record<Role, string> = {
  OWNER: "Pemilik",
  ADMIN: "Admin",
  CASHIER: "Kasir",
};

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? "/";

  const { data: users = [] } = useAsyncData(() =>
    getRepo().then((r) => r.listUsers()),
  );

  const [selected, setSelected] = useState<User | null>(null);
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function press(d: string) {
    setError(null);
    setPin((p) => (p.length >= 8 ? p : p + d));
  }

  async function submit() {
    if (!selected || pin.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const u = await login(selected.username, pin);
      if (u) {
        navigate(from, { replace: true });
      } else {
        setError("PIN salah");
        setPin("");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-100 p-4 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-lg dark:border-slate-800 dark:bg-slate-900">
        <p className="font-mono text-xs uppercase tracking-widest text-teal-700 dark:text-teal-400">
          POS v1
        </p>

        {!selected ? (
          <>
            <h1 className="mb-1 text-xl font-bold">Pilih pengguna</h1>
            <p className="mb-4 text-sm text-slate-500">Masuk untuk mulai bekerja.</p>
            <div className="space-y-2">
              {users.map((u) => (
                <button
                  key={u.id}
                  onClick={() => {
                    setSelected(u);
                    setPin("");
                    setError(null);
                  }}
                  className="flex w-full items-center justify-between rounded-xl border border-slate-200 px-4 py-3 text-left transition hover:border-teal-600 dark:border-slate-700"
                >
                  <span className="font-medium">{u.name}</span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500 dark:bg-slate-800">
                    {ROLE_LABEL[u.role]}
                  </span>
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <h1 className="mb-1 text-xl font-bold">{selected.name}</h1>
            <button
              onClick={() => {
                setSelected(null);
                setPin("");
                setError(null);
              }}
              className="mb-4 text-sm text-slate-500 hover:text-teal-700 dark:hover:text-teal-400"
            >
              ← Ganti pengguna
            </button>

            {/* Titik PIN */}
            <div className="mb-4 flex justify-center gap-3" aria-label="PIN">
              {Array.from({ length: Math.max(4, pin.length) }).map((_, i) => (
                <span
                  key={i}
                  className={`h-3.5 w-3.5 rounded-full ${
                    i < pin.length
                      ? "bg-teal-600 dark:bg-teal-500"
                      : "bg-slate-200 dark:bg-slate-700"
                  }`}
                />
              ))}
            </div>

            {error && (
              <p className="mb-3 text-center text-sm font-medium text-red-600 dark:text-red-400">
                {error}
              </p>
            )}

            {/* Keypad */}
            <div className="grid grid-cols-3 gap-2">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
                <KeypadButton key={d} onClick={() => press(d)}>
                  {d}
                </KeypadButton>
              ))}
              <KeypadButton onClick={() => setPin("")}>C</KeypadButton>
              <KeypadButton onClick={() => press("0")}>0</KeypadButton>
              <KeypadButton onClick={() => setPin((p) => p.slice(0, -1))}>⌫</KeypadButton>
            </div>

            <button
              onClick={submit}
              disabled={busy || pin.length === 0}
              className="mt-4 w-full rounded-xl bg-teal-700 py-3 text-base font-bold text-white hover:bg-teal-600 disabled:opacity-40"
            >
              {busy ? "Memeriksa…" : "Masuk"}
            </button>
          </>
        )}

        <p className="mt-5 text-center text-xs text-slate-400">
          Demo — owner: 1234 · admin: 1111 · kasir: 0000
        </p>
      </div>
    </main>
  );
}

function KeypadButton({
  children,
  onClick,
}: {
  children: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-xl border border-slate-200 py-4 text-xl font-semibold tabular-nums transition hover:border-teal-600 hover:bg-slate-50 active:scale-95 dark:border-slate-700 dark:hover:bg-slate-800"
    >
      {children}
    </button>
  );
}
