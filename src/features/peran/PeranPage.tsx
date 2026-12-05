import { useMemo, useState, type ReactNode } from "react";
import { getRepo, type RoleWithPermissions } from "@/data/repo";
import type { Permission } from "@/domain/types";
import { useAsyncData } from "@/hooks/useAsyncData";
import { Modal, ModalFooter, ErrorState } from "@/components";

export function PeranPage() {
  const { data, loading, reload, error: loadError } = useAsyncData(async () => {
    const repo = await getRepo();
    const [roles, permissions] = await Promise.all([
      repo.listRoles(),
      repo.listPermissions(),
    ]);
    return { roles, permissions };
  });
  const roles = data?.roles ?? [];
  const permissions = data?.permissions ?? [];

  // Peta key permission → nama modul, untuk menampilkan chip modul di tiap kartu.
  const moduleByKey = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of permissions) m.set(p.key, p.module);
    return m;
  }, [permissions]);
  const modulesOf = (keys: string[]) => {
    const set = new Set<string>();
    for (const k of keys) {
      const mod = moduleByKey.get(k);
      if (mod) set.add(mod);
    }
    return [...set];
  };

  const [showAdd, setShowAdd] = useState(false);
  const [edit, setEdit] = useState<RoleWithPermissions | null>(null);
  const [del, setDel] = useState<RoleWithPermissions | null>(null);

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-10 border-b border-line bg-panel px-6 py-4">
        <h1 className="text-xl font-bold">Peran &amp; Hak Akses</h1>
        <p className="text-sm text-ink-muted">Atur peran dan hak akses tiap modul</p>
      </header>

      <div className="px-6 py-5">
        <div className="mb-4 flex items-center justify-between gap-3">
          <p className="text-sm text-ink-muted">{roles.length} peran</p>
          <button
            onClick={() => setShowAdd(true)}
            className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-brand transition hover:bg-brand-700"
          >
            + Tambah Peran
          </button>
        </div>
        {loadError ? (
          <ErrorState message={loadError} onRetry={reload} />
        ) : loading ? (
          <p className="py-10 text-center text-ink-faint">Memuat…</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {roles.map((r) => (
              <RoleCard
                key={r.id}
                role={r}
                modules={modulesOf(r.permissions)}
                onEdit={() => setEdit(r)}
                onDelete={() => setDel(r)}
              />
            ))}
          </div>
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
        />
      )}
      {del && (
        <DeleteRoleDialog
          role={del}
          onClose={() => setDel(null)}
          onDeleted={() => {
            setDel(null);
            reload();
          }}
        />
      )}
    </div>
  );
}

function Tag({
  children,
  tone = "slate",
}: {
  children: React.ReactNode;
  tone?: "slate" | "brand" | "violet";
}) {
  const cls =
    tone === "brand"
      ? "bg-brand-100 text-brand-700 dark:bg-brand-950 dark:text-brand-300"
      : tone === "violet"
        ? "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300"
        : "bg-subtle text-ink-muted";
  return (
    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${cls}`}>
      {children}
    </span>
  );
}

function RoleCard({
  role: r,
  modules,
  onEdit,
  onDelete,
}: {
  role: RoleWithPermissions;
  modules: string[];
  onEdit: () => void;
  onDelete: () => void;
}) {
  const kind = r.isSuperadmin ? "super" : r.isSystem ? "system" : "custom";
  const iconTone = {
    super: "bg-brand-50 text-brand-600 dark:bg-brand-950 dark:text-brand-300",
    system: "bg-blue-50 text-blue-600 dark:bg-blue-950 dark:text-blue-300",
    custom: "bg-violet-50 text-violet-600 dark:bg-violet-950 dark:text-violet-300",
  }[kind];

  return (
    <div className="flex flex-col rounded-2xl border border-line bg-card p-5 shadow-card transition hover:border-brand-400 hover:shadow-pop">
      <div className="flex items-start gap-3">
        <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${iconTone}`}>
          <ShieldIcon />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-base font-bold">{r.name}</h3>
            {r.isSuperadmin ? (
              <Tag tone="brand">akses penuh</Tag>
            ) : r.isSystem ? (
              <Tag>bawaan</Tag>
            ) : (
              <Tag tone="violet">kustom</Tag>
            )}
          </div>
          <p className="mt-0.5 text-xs text-ink-faint">
            {r.isSuperadmin ? "Akses penuh (bypass)" : `${r.permissions.length} izin akses`}
          </p>
        </div>
      </div>

      {/* Modul yang bisa diakses */}
      <div className="mt-3 flex min-h-[1.75rem] flex-wrap gap-1.5">
        {r.isSuperadmin ? (
          <Chip tone="brand">Semua modul</Chip>
        ) : modules.length === 0 ? (
          <span className="text-xs italic text-ink-faint">Belum ada akses modul</span>
        ) : (
          modules.map((m) => <Chip key={m}>{m}</Chip>)
        )}
      </div>

      {/* Aksi */}
      <div className="mt-4 flex items-center gap-2 border-t border-line pt-3">
        <button
          onClick={onEdit}
          className="flex-1 rounded-lg bg-subtle px-3 py-2 text-sm font-semibold text-ink transition hover:bg-line"
        >
          {r.isSuperadmin ? "Lihat detail" : "Ubah akses"}
        </button>
        {!r.isSystem && (
          <button
            onClick={onDelete}
            aria-label={`Hapus peran ${r.name}`}
            title="Hapus peran"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-ink-faint transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
          >
            <TrashIcon />
          </button>
        )}
      </div>
    </div>
  );
}

function Chip({ children, tone }: { children: ReactNode; tone?: "brand" }) {
  return (
    <span
      className={`rounded-md px-2 py-0.5 text-xs font-medium ${
        tone === "brand"
          ? "bg-brand-50 text-brand-700 dark:bg-brand-950 dark:text-brand-200"
          : "bg-subtle text-ink-muted"
      }`}
    >
      {children}
    </span>
  );
}

function ShieldIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m2 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
      <path d="M10 11v6M14 11v6" />
    </svg>
  );
}

function RoleDialog({
  permissions,
  role,
  onClose,
  onSaved,
}: {
  permissions: Permission[];
  role?: RoleWithPermissions;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isEdit = !!role;
  const isSuper = role?.isSuperadmin ?? false;
  const isSystem = role?.isSystem ?? false;

  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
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

  function toggleModule(perms: Permission[], allOn: boolean) {
    setSelected((s) => {
      const n = new Set(s);
      for (const p of perms) {
        if (allOn) n.delete(p.key);
        else n.add(p.key);
      }
      return n;
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (isSuper) {
      onClose();
      return;
    }
    setError(null);
    setPending(true);
    try {
      const repo = await getRepo();
      const input = { name, permissions: [...selected] };
      if (isEdit && role) await repo.updateRole(role.id, input);
      else await repo.createRole(input);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan peran");
    } finally {
      setPending(false);
    }
  }

  return (
    <Modal
      title={isSuper ? role?.name ?? "Peran" : isEdit ? "Ubah Peran" : "Tambah Peran"}
      subtitle={isSuper ? "Hanya lihat, akses penuh" : "Atur nama & hak akses modul"}
      onClose={onClose}
      onSubmit={submit}
      size="lg"
      busy={pending}
      footer={
        isSuper ? (
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-xl bg-brand-600 py-2.5 text-sm font-semibold text-white shadow-brand transition hover:bg-brand-700"
          >
            Tutup
          </button>
        ) : (
          <ModalFooter
            pending={pending}
            onClose={onClose}
            label={isEdit ? "Simpan Perubahan" : "Tambah Peran"}
          />
        )
      }
    >
      {isSuper ? (
              <div className="rounded-xl border border-brand-200 bg-brand-50 p-4 text-sm text-brand-800 dark:border-brand-900 dark:bg-brand-950 dark:text-brand-200">
                <p className="font-semibold">Akses penuh (bypass)</p>
                <p className="mt-1 leading-relaxed">
                  Peran <b>Superadmin</b> otomatis memiliki semua izin dan tidak
                  dapat diubah. Gunakan peran ini hanya untuk pemilik sistem.
                </p>
              </div>
            ) : (
              <div className="space-y-5">
                {error && (
                  <p
                    role="alert"
                    className="rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700 dark:bg-red-950 dark:text-red-300"
                  >
                    {error}
                  </p>
                )}
                {/* Nama peran */}
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-ink-muted">
                    Nama peran *
                  </label>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    disabled={isSystem}
                    required
                    autoFocus={!isSystem}
                    placeholder="mis. Supervisor"
                    className="w-full rounded-xl border border-line bg-subtle px-3.5 py-2.5 text-ink outline-none transition focus:border-brand-500 focus:bg-card focus:ring-2 focus:ring-brand-500/20 disabled:opacity-60"
                  />
                  {isSystem && (
                    <p className="mt-1.5 text-xs text-ink-faint">
                      Peran bawaan: nama terkunci, tapi hak aksesnya tetap bisa diatur.
                    </p>
                  )}
                </div>

                {/* Hak akses */}
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <p className="text-sm font-semibold">Hak akses modul</p>
                    <span className="rounded-full bg-subtle px-2 py-0.5 text-xs font-medium text-ink-muted">
                      {selected.size} dipilih
                    </span>
                  </div>
                  <div className="space-y-2.5">
                    {Object.entries(byModule).map(([module, perms]) => {
                      const checkedCount = perms.filter((p) => selected.has(p.key)).length;
                      const allOn = checkedCount === perms.length;
                      return (
                        <div key={module} className="overflow-hidden rounded-xl border border-line">
                          <div className="flex items-center justify-between bg-subtle px-3 py-2">
                            <p className="text-xs font-semibold text-ink-muted">
                              {module}
                            </p>
                            <button
                              type="button"
                              onClick={() => toggleModule(perms, allOn)}
                              className="text-xs font-medium text-brand-600 transition hover:text-brand-700 hover:underline"
                            >
                              {allOn ? "Hapus semua" : "Pilih semua"}
                            </button>
                          </div>
                          <div className="divide-y divide-line">
                            {perms.map((p) => {
                              const on = selected.has(p.key);
                              return (
                                <label
                                  key={p.key}
                                  className="flex cursor-pointer items-center gap-3 px-3 py-2.5 transition hover:bg-subtle"
                                >
                                  <input
                                    type="checkbox"
                                    checked={on}
                                    onChange={() => toggle(p.key)}
                                    className="peer sr-only"
                                  />
                                  <span
                                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition peer-focus-visible:ring-2 peer-focus-visible:ring-brand-500/40 peer-focus-visible:ring-offset-2 ${
                                      on
                                        ? "border-brand-600 bg-brand-600 text-white"
                                        : "border-line bg-card"
                                    }`}
                                  >
                                    {on && <CheckIcon />}
                                  </span>
                                  <span className="min-w-0 flex-1 text-sm">{p.label}</span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
    </Modal>
  );
}

function DeleteRoleDialog({
  role,
  onClose,
  onDeleted,
}: {
  role: RoleWithPermissions;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setError(null);
    setPending(true);
    try {
      const repo = await getRepo();
      await repo.deleteRole(role.id);
      onDeleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menghapus peran");
    } finally {
      setPending(false);
    }
  }

  return (
    <Modal
      title="Hapus Peran"
      subtitle={role.name}
      onClose={onClose}
      busy={pending}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-xl border border-line py-2.5 text-sm font-medium text-ink transition hover:bg-subtle"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={confirm}
            disabled={pending}
            className="flex-1 rounded-xl bg-red-600 py-2.5 text-sm font-semibold text-white transition hover:bg-red-700 disabled:opacity-50"
          >
            {pending ? "Menghapus…" : "Hapus Peran"}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-ink">
          Hapus peran <b>{role.name}</b>? Tindakan ini tidak dapat dibatalkan.
        </p>
        <p className="text-sm text-ink-muted">
          Peran yang masih dipakai pengguna tidak dapat dihapus. Pindahkan dulu pengguna ke
          peran lain bila perlu.
        </p>
        {error && (
          <p
            role="alert"
            className="rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700 dark:bg-red-950 dark:text-red-300"
          >
            {error}
          </p>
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
