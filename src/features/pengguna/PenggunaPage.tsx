import { useEffect, useMemo, useState } from "react";
import { getRepo, type RoleWithPermissions } from "@/data/repo";
import type { User } from "@/domain/types";
import { useAsyncData } from "@/hooks/useAsyncData";
import { useClientPagination } from "@/hooks/useClientPagination";
import { Field, Input, Modal, ModalFooter, Pagination, ErrorState, XIcon } from "@/components";

export function PenggunaPage() {
  const { data, loading, reload, error: loadError } = useAsyncData(async () => {
    const repo = await getRepo();
    const [users, roles] = await Promise.all([repo.listUsers(), repo.listRoles()]);
    return { users, roles };
  });
  const users = data?.users ?? [];
  const roles = data?.roles ?? [];

  const [showAdd, setShowAdd] = useState(false);
  const [edit, setEdit] = useState<User | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Pencarian + filter + pagination (sisi klien)
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== "all" && u.roleId !== roleFilter) return false;
      if (statusFilter === "active" && !u.isActive) return false;
      if (statusFilter === "inactive" && u.isActive) return false;
      if (q && !(u.name.toLowerCase().includes(q) || u.username.toLowerCase().includes(q)))
        return false;
      return true;
    });
  }, [users, query, roleFilter, statusFilter]);

  const { pageRows, page, setPage, pageCount, pageSize, setPageSize, total } =
    useClientPagination(filtered, `${query}|${roleFilter}|${statusFilter}`, 10);

  async function toggleActive(u: User) {
    setError(null);
    try {
      const repo = await getRepo();
      await repo.updateUser({ id: u.id, isActive: !u.isActive });
      reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal mengubah status");
    }
  }

  // Toast error auto-hilang setelah beberapa detik (selain bisa ditutup manual).
  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(null), 5000);
    return () => clearTimeout(t);
  }, [error]);

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-10 border-b border-line bg-panel px-6 py-4">
        <h1 className="text-xl font-bold">Pengguna</h1>
        <p className="text-sm text-ink-muted">{users.length} akun pengguna</p>
      </header>

      <div className="px-6 py-5">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <div className="relative min-w-[200px] flex-1">
            <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-ink-faint">
              <SearchIcon />
            </span>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari nama / username…"
              className="w-full rounded-xl border border-line bg-subtle py-2.5 pl-10 pr-4 text-sm text-ink outline-none transition focus:border-brand-500 focus:bg-card focus:ring-2 focus:ring-brand-500/20"
            />
          </div>
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            aria-label="Filter peran"
            className="rounded-xl border border-line bg-subtle px-3 py-2.5 text-sm text-ink outline-none transition focus:border-brand-500 focus:bg-card"
          >
            <option value="all">Semua peran</option>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            aria-label="Filter status"
            className="rounded-xl border border-line bg-subtle px-3 py-2.5 text-sm text-ink outline-none transition focus:border-brand-500 focus:bg-card"
          >
            <option value="all">Semua status</option>
            <option value="active">Aktif</option>
            <option value="inactive">Nonaktif</option>
          </select>
          <button
            onClick={() => {
              setShowAdd(true);
              setError(null);
            }}
            className="shrink-0 rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-brand transition hover:bg-brand-700"
          >
            + Tambah Pengguna
          </button>
        </div>
        <div className="overflow-x-auto rounded-xl border border-line bg-card shadow-card">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-ink-muted">
                <th className="px-4 py-3 font-semibold">Nama</th>
                <th className="px-4 py-3 font-semibold">Username</th>
                <th className="px-4 py-3 font-semibold">Peran</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 text-right font-semibold">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loadError ? (
                <tr>
                  <td colSpan={5} className="px-4 py-0">
                    <ErrorState message={loadError} onRetry={reload} />
                  </td>
                </tr>
              ) : loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-ink-faint">
                    Memuat…
                  </td>
                </tr>
              ) : pageRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-ink-faint">
                    {users.length === 0
                      ? "Belum ada pengguna."
                      : "Tidak ada pengguna cocok dengan filter."}
                  </td>
                </tr>
              ) : (
                pageRows.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-3 font-medium">{u.name}</td>
                    <td className="px-4 py-3 text-ink-muted">{u.username}</td>
                    <td className="px-4 py-3">
                      <span className="rounded-full bg-subtle px-2 py-0.5 text-xs font-medium text-ink-muted">
                        {u.roleName}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {u.isActive ? (
                        <span className="font-medium text-emerald-600 dark:text-emerald-400">Aktif</span>
                      ) : (
                        <span className="text-ink-faint">Nonaktif</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          onClick={() => toggleActive(u)}
                          className="rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-ink-muted transition hover:border-brand-500 hover:text-brand-600"
                        >
                          {u.isActive ? "Nonaktifkan" : "Aktifkan"}
                        </button>
                        <button
                          onClick={() => {
                            setEdit(u);
                            setError(null);
                          }}
                          className="rounded-lg border border-line px-3 py-1.5 text-xs font-medium transition hover:border-brand-500 hover:text-brand-600"
                        >
                          Ubah
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <Pagination
          page={page}
          pageCount={pageCount}
          total={total}
          pageSize={pageSize}
          onPage={setPage}
          onPageSize={setPageSize}
          unit="akun"
        />
      </div>

      {showAdd && (
        <UserDialog
          roles={roles}
          onClose={() => setShowAdd(false)}
          onSaved={() => {
            setShowAdd(false);
            reload();
          }}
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
        />
      )}
      {error && (
        <div
          role="alert"
          className="fixed bottom-4 left-1/2 z-30 flex -translate-x-1/2 items-center gap-3 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white shadow-lg"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Tutup pesan"
            className="-mr-1 rounded p-1 text-white/80 transition hover:bg-white/20 hover:text-white"
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}

function UserDialog({
  roles,
  user,
  onClose,
  onSaved,
}: {
  roles: RoleWithPermissions[];
  user?: User;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isEdit = !!user;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState(user?.name ?? "");
  const [username, setUsername] = useState(user?.username ?? "");
  const [roleId, setRoleId] = useState(user?.roleId || roles[0]?.id || "");
  const [pin, setPin] = useState("");
  const [isActive, setIsActive] = useState(user?.isActive ?? true);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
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
      setError(err instanceof Error ? err.message : "Gagal menyimpan pengguna");
    } finally {
      setPending(false);
    }
  }

  return (
    <Modal
      title={isEdit ? "Ubah Pengguna" : "Tambah Pengguna"}
      subtitle="Akun & peran pengguna"
      onClose={onClose}
      onSubmit={submit}
      busy={pending}
      footer={
        <ModalFooter
          pending={pending}
          onClose={onClose}
          label={isEdit ? "Simpan Perubahan" : "Tambah Pengguna"}
        />
      }
    >
      <div className="space-y-3">
        {error && (
          <p
            role="alert"
            className="rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700 dark:bg-red-950 dark:text-red-300"
          >
            {error}
          </p>
        )}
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
            className="w-full rounded-lg border border-line bg-subtle px-3 py-2 text-ink outline-none transition focus:border-brand-500 focus:bg-card focus:ring-2 focus:ring-brand-500/20"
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
          <label className="flex cursor-pointer items-center gap-3 rounded-lg py-1.5 text-sm">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="peer sr-only"
            />
            <span
              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition peer-focus-visible:ring-2 peer-focus-visible:ring-brand-500/40 peer-focus-visible:ring-offset-2 ${
                isActive ? "border-brand-600 bg-brand-600 text-white" : "border-line bg-card"
              }`}
            >
              {isActive && <CheckIcon />}
            </span>
            Akun aktif
          </label>
        )}
      </div>
    </Modal>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.3-4.3" />
    </svg>
  );
}
