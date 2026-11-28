import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { getRepo, type RoleWithPermissions } from "@/data/repo";
import type { Permission } from "@/domain/types";
import { useAsyncData } from "@/hooks/useAsyncData";
import { DialogButtons, Field, Input, Overlay } from "@/components";

export function PeranPage() {
  const { data, loading, reload } = useAsyncData(async () => {
    const repo = await getRepo();
    const [roles, permissions] = await Promise.all([
      repo.listRoles(),
      repo.listPermissions(),
    ]);
    return { roles, permissions };
  });
  const roles = data?.roles ?? [];
  const permissions = data?.permissions ?? [];

  const [showAdd, setShowAdd] = useState(false);
  const [edit, setEdit] = useState<RoleWithPermissions | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleDelete(r: RoleWithPermissions) {
    setError(null);
    if (!window.confirm(`Hapus peran "${r.name}"?`)) return;
    try {
      const repo = await getRepo();
      await repo.deleteRole(r.id);
      reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menghapus peran");
    }
  }

  return (
    <main className="min-h-screen bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-3xl items-center gap-3">
          <Link to="/" className="text-sm text-slate-500 hover:text-teal-700 dark:hover:text-teal-400">
            ← Beranda
          </Link>
          <h1 className="text-lg font-bold">Peran &amp; Hak Akses</h1>
          <button
            onClick={() => {
              setShowAdd(true);
              setError(null);
            }}
            className="ml-auto rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-600"
          >
            + Tambah Peran
          </button>
        </div>
      </header>

      <div className="mx-auto max-w-3xl space-y-3 p-4">
        {loading ? (
          <p className="py-10 text-center text-slate-400">Memuat…</p>
        ) : (
          roles.map((r) => (
            <div
              key={r.id}
              className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="font-semibold">{r.name}</h3>
                  {r.isSuperadmin ? (
                    <Tag tone="teal">akses penuh</Tag>
                  ) : r.isSystem ? (
                    <Tag>bawaan</Tag>
                  ) : (
                    <Tag tone="violet">kustom</Tag>
                  )}
                </div>
                <p className="text-xs text-slate-400">
                  {r.isSuperadmin
                    ? "Semua permission (bypass)"
                    : `${r.permissions.length} permission`}
                </p>
              </div>
              <div className="flex shrink-0 gap-2">
                <button
                  onClick={() => {
                    setEdit(r);
                    setError(null);
                  }}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium hover:border-teal-600 hover:text-teal-700 dark:border-slate-700 dark:hover:text-teal-400"
                >
                  {r.isSuperadmin ? "Lihat" : "Ubah"}
                </button>
                {!r.isSystem && (
                  <button
                    onClick={() => handleDelete(r)}
                    className="rounded-lg border border-red-300 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 dark:border-red-900 dark:hover:bg-red-950"
                  >
                    Hapus
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {showAdd && (
        <RoleDialog
          permissions={permissions}
          onClose={() => setShowAdd(false)}
          onSaved={() => {
            setShowAdd(false);
            reload();
          }}
          onError={setError}
        />
      )}
      {edit && (
        <RoleDialog
          permissions={permissions}
          role={edit}
          onClose={() => setEdit(null)}
          onSaved={() => {
            setEdit(null);
            reload();
          }}
          onError={setError}
        />
      )}
      {error && (
        <p className="fixed bottom-4 left-1/2 z-30 -translate-x-1/2 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white shadow-lg">
          {error}
        </p>
      )}
    </main>
  );
}

function Tag({
  children,
  tone = "slate",
}: {
  children: React.ReactNode;
  tone?: "slate" | "teal" | "violet";
}) {
  const cls =
    tone === "teal"
      ? "bg-teal-100 text-teal-700 dark:bg-teal-950 dark:text-teal-300"
      : tone === "violet"
        ? "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300"
        : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400";
  return (
    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${cls}`}>
      {children}
    </span>
  );
}

function RoleDialog({
  permissions,
  role,
  onClose,
  onSaved,
  onError,
}: {
  permissions: Permission[];
  role?: RoleWithPermissions;
  onClose: () => void;
  onSaved: () => void;
  onError: (msg: string | null) => void;
}) {
  const isEdit = !!role;
  const isSuper = role?.isSuperadmin ?? false;
  const isSystem = role?.isSystem ?? false;

  const [pending, setPending] = useState(false);
  const [name, setName] = useState(role?.name ?? "");
  const [selected, setSelected] = useState<Set<string>>(
    new Set(role?.permissions ?? []),
  );

  const byModule = useMemo(() => {
    const acc: Record<string, Permission[]> = {};
    for (const p of permissions) (acc[p.module] ??= []).push(p);
    return acc;
  }, [permissions]);

  function toggle(key: string) {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (isSuper) {
      onClose();
      return;
    }
    onError(null);
    setPending(true);
    try {
      const repo = await getRepo();
      const input = { name, permissions: [...selected] };
      if (isEdit && role) await repo.updateRole(role.id, input);
      else await repo.createRole(input);
      onSaved();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Gagal menyimpan peran");
    } finally {
      setPending(false);
    }
  }

  return (
    <Overlay onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <h2 className="text-lg font-bold">
          {isSuper ? role?.name : isEdit ? "Ubah Peran" : "Tambah Peran"}
        </h2>

        {isSuper ? (
          <p className="rounded-lg bg-teal-50 px-3 py-3 text-sm text-teal-800 dark:bg-teal-950 dark:text-teal-200">
            Peran <b>Superadmin</b> memiliki akses penuh ke semua fitur dan tidak
            dapat diubah.
          </p>
        ) : (
          <>
            <Field label="Nama peran *">
              <Input value={name} onChange={setName} disabled={isSystem} required />
            </Field>
            {isSystem && (
              <p className="-mt-1 text-xs text-slate-400">
                Peran bawaan — nama tak bisa diubah, tapi hak aksesnya bisa.
              </p>
            )}
            <div className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
              {Object.entries(byModule).map(([module, perms]) => (
                <div key={module}>
                  <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">
                    {module}
                  </p>
                  <div className="space-y-1.5">
                    {perms.map((p) => (
                      <label key={p.key} className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={selected.has(p.key)}
                          onChange={() => toggle(p.key)}
                          className="h-4 w-4 accent-teal-700"
                        />
                        {p.label}
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        <DialogButtons
          pending={pending}
          onClose={onClose}
          label={isSuper ? "Tutup" : isEdit ? "Simpan" : "Tambah"}
        />
      </form>
    </Overlay>
  );
}
