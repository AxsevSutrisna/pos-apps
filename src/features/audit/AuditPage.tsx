import { useMemo, useState } from "react";
import { getRepo } from "@/data/repo";
import { useAsyncData } from "@/hooks/useAsyncData";
import { AUDIT_LABEL, SENSITIVE_ACTIONS, auditLabel, type AuditAction } from "@/domain/audit";
import { ErrorState } from "@/components";

const ACTIONS = Object.keys(AUDIT_LABEL) as AuditAction[];
const SENSITIVE = new Set<string>(SENSITIVE_ACTIONS);

function fmtDateTime(iso: string): string {
  return new Date(iso).toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function AuditPage() {
  const [action, setAction] = useState<string>("");
  const { data, loading, reload, error } = useAsyncData(() =>
    getRepo().then((r) => r.listAuditLogs({ action: action || undefined, limit: 300 })),
  );
  const rows = data ?? [];

  function changeAction(a: string) {
    setAction(a);
    reload();
  }

  const sensitiveCount = useMemo(() => rows.filter((r) => SENSITIVE.has(r.action)).length, [rows]);

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-10 border-b border-line bg-panel px-6 py-4">
        <h1 className="text-xl font-bold">Jejak Audit</h1>
        <p className="text-sm text-ink-muted">
          Catatan aksi sensitif: void, retur, kas, piutang, hutang &amp; pengeluaran
        </p>
      </header>

      <div className="space-y-4 px-6 py-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <select
            value={action}
            onChange={(e) => changeAction(e.target.value)}
            className="rounded-lg border border-line bg-subtle px-3 py-2 text-sm text-ink outline-none transition focus:border-brand-500 focus:bg-card"
          >
            <option value="">Semua aksi</option>
            {ACTIONS.map((a) => (
              <option key={a} value={a}>
                {AUDIT_LABEL[a]}
              </option>
            ))}
          </select>
          {sensitiveCount > 0 && (
            <span className="text-sm text-ink-muted">
              Aksi sensitif:{" "}
              <span className="font-semibold text-amber-600 dark:text-amber-400">{sensitiveCount}</span>
            </span>
          )}
        </div>

        {error ? (
          <ErrorState message={error} onRetry={reload} />
        ) : loading ? (
          <p className="py-10 text-center text-sm text-ink-faint">Memuat…</p>
        ) : rows.length === 0 ? (
          <p className="py-10 text-center text-sm text-ink-faint">Belum ada catatan audit.</p>
        ) : (
          <div className="overflow-hidden rounded-xl border border-line">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line bg-subtle text-left text-xs font-semibold text-ink-muted">
                  <th className="px-4 py-2.5">Waktu</th>
                  <th className="px-4 py-2.5">Aksi</th>
                  <th className="px-4 py-2.5">Detail</th>
                  <th className="hidden px-4 py-2.5 sm:table-cell">Oleh</th>
                  <th className="hidden px-4 py-2.5 md:table-cell">Disetujui</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="whitespace-nowrap px-4 py-2.5 text-ink-muted tabular-nums">
                      {fmtDateTime(r.at)}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={[
                          "inline-block rounded-full px-2 py-0.5 text-xs font-semibold",
                          SENSITIVE.has(r.action)
                            ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                            : "bg-subtle text-ink-muted",
                        ].join(" ")}
                      >
                        {auditLabel(r.action)}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-ink">{r.detail ?? "—"}</td>
                    <td className="hidden px-4 py-2.5 text-ink-muted sm:table-cell">
                      {r.userName ?? "—"}
                    </td>
                    <td className="hidden px-4 py-2.5 text-ink-muted md:table-cell">
                      {r.approvedBy ? (
                        <span className="font-medium text-emerald-700 dark:text-emerald-400">
                          {r.approvedBy}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
