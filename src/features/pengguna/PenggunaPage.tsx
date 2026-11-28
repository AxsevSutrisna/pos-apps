import { useState } from "react";
import { Link } from "react-router-dom";
import { getRepo, type RoleWithPermissions } from "@/data/repo";
import type { User } from "@/domain/types";
import { useAsyncData } from "@/hooks/useAsyncData";
import { DialogButtons, Field, Input, Overlay } from "@/components";

export function PenggunaPage() {
  const { data, loading, reload } = useAsyncData(async () => {
    const repo = await getRepo();
    const [users, roles] = await Promise.all([repo.listUsers(), repo.listRoles()]);
    return { users, roles };
  });
  const users = data?.users ?? [];
  const roles = data?.roles ?? [];

  const [showAdd, setShowAdd] = useState(false);
  const [edit, setEdit] = useState<User | null>(null);
  const [error, setError] = useState<string | null>(null);

  return (
    <main className="min-h-screen bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-4xl items-center gap-3">
          <Link to="/" className="text-sm text-slate-500 hover:text-teal-700 dark:hover:text-teal-400">
            ← Beranda
          </Link>
          <h1 className="text-lg font-bold">Pengguna</h1>
          <span className="ml-1 text-sm text-slate-400">{users.length} akun</span>
          <button
            onClick={() => {
              setShowAdd(true);
              setError(null);
            }}
            className="ml-auto rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-600"
          >
            + Tambah Pengguna
          </button>
        </div>
      </header>

      <div className="mx-auto max-w-4xl p-4">
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500 dark:border-slate-800">
                <th className="px-4 py-3 font-semibold">Nama</th>
                <th className="px-4 py-3 font-semibold">Username</th>
                <th className="px-4 py-3 font-semibold">Peran</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 text-right font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-slate-400">
                    Memuat…
                  </td>
                </tr>
              ) : (
                users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-3 font-medium">{u.name}</td>
                    <td className="px-4 py-3 text-slate-500">{u.username}</td>
                    <td className="px-4 py-3">
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {u.roleName}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {u.isActive ? (
                        <span className="text-emerald-600 dark:text-emerald-400">Aktif</span>
                      ) : (
                        <span className="text-slate-400">Nonaktif</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => {
                          setEdit(u);
                          setError(null);
                        }}
                        className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium hover:border-teal-600 hover:text-teal-700 dark:border-slate-700 dark:hover:text-teal-400"
                      >
                        Ubah
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showAdd && (
        <UserDialog
          roles={roles}
          onClose={() => setShowAdd(false)}
          onSaved={() => {
            setShowAdd(false);
            reload();
          }}
          onError={setError}
        />
      )}
      {edit && (
        <UserDialog
          roles={roles}
          user={edit}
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

function UserDialog({
  roles,
  user,
  onClose,
  onSaved,
  onError,
}: {
  roles: RoleWithPermissions[];
  user?: User;
  onClose: () => void;
  onSaved: () => void;
  onError: (msg: string | null) => void;
}) {
  const isEdit = !!user;
  const [pending, setPending] = useState(false);
  const [name, setName] = useState(user?.name ?? "");
  const [username, setUsername] = useState(user?.username ?? "");
  const [roleId, setRoleId] = useState(user?.roleId || roles[0]?.id || "");
  const [pin, setPin] = useState("");
  const [isActive, setIsActive] = useState(user?.isActive ?? true);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    onError(null);
    setPending(true);
    try {
      const repo = await getRepo();
      if (isEdit && user) {
        await repo.updateUser({
          id: user.id,
          name,
          roleId,
          isActive,
          pin: pin || undefined,
        });
      } else {
        await repo.createUser({ name, username, pin, roleId });
      }
      onSaved();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Gagal menyimpan pengguna");
    } finally {
      setPending(false);
    }
  }

  return (
    <Overlay onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <h2 className="text-lg font-bold">{isEdit ? "Ubah Pengguna" : "Tambah Pengguna"}</h2>
        <Field label="Nama *">
          <Input value={name} onChange={setName} autoFocus required />
        </Field>
        <Field label="Username *">
          <Input value={username} onChange={setUsername} disabled={isEdit} required />
        </Field>
        <Field label="Peran *">
          <select
            value={roleId}
            onChange={(e) => setRoleId(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 outline-none focus:border-teal-600 dark:border-slate-700 dark:bg-slate-950"
          >
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label={isEdit ? "PIN baru (kosongkan bila tak diubah)" : "PIN *"}>
          <Input value={pin} onChange={setPin} inputMode="numeric" required={!isEdit} />
        </Field>
        {isEdit && (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="h-4 w-4 accent-teal-700"
            />
            Akun aktif
          </label>
        )}
        <DialogButtons pending={pending} onClose={onClose} label={isEdit ? "Simpan" : "Tambah"} />
      </form>
    </Overlay>
  );
}
