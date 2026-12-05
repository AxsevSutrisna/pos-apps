import type {
  CashMovementRow,
  CashSession,
  CashSessionSummary,
  PayMethod,
} from "@/domain/types";
import type {
  AddCashMovementInput,
  CloseCashSessionInput,
  OpenCashSessionInput,
  Repo,
} from "../repo";
import type { SqliteContext } from "./context";
import { nowIso, uid } from "./helpers";

// Kolom baku satu sesi kas (dengan nama pembuka & penutup).
const CASH_SESSION_SELECT =
  `SELECT cs.id, cs.openedAt, ou.name AS openedByName, cs.openingFloat,
          cs.closedAt, cu.name AS closedByName, cs.countedCash, cs.expectedCash,
          cs.status, cs.note
   FROM CashSession cs
   LEFT JOIN User ou ON ou.id = cs.openedBy
   LEFT JOIN User cu ON cu.id = cs.closedBy`;

// Rekap satu sesi kas: tunai, kas masuk/keluar, perkiraan laci & selisih.
// Rentang = [openedAt, closedAt || sekarang]. Expected pakai snapshot bila sudah
// ditutup, atau hitung langsung bila masih OPEN.
async function buildCashSummary(
  db: SqliteContext["db"],
  session: CashSession,
): Promise<CashSessionSummary> {
  const open = session.openedAt;
  const close = session.closedAt ?? new Date().toISOString();

  const byMethod = await db.select<{ method: PayMethod; amount: number; count: number }[]>(
    `SELECT p.method, COALESCE(SUM(p.amount), 0) AS amount, COUNT(*) AS count
     FROM Payment p JOIN Sale s ON s.id = p.saleId
     WHERE s.status IN ('COMPLETED', 'RETURNED') AND p.at >= $1 AND p.at <= $2
     GROUP BY p.method`,
    [open, close],
  );
  const cashSales = byMethod.find((m) => m.method === "CASH")?.amount ?? 0;

  const mv = await db.select<{ type: string; amount: number }[]>(
    "SELECT type, amount FROM CashMovement WHERE sessionId = $1",
    [session.id],
  );
  const cashIn = mv.filter((m) => m.type === "CASH_IN").reduce((s, m) => s + m.amount, 0);
  const cashOut = mv.filter((m) => m.type === "CASH_OUT").reduce((s, m) => s + m.amount, 0);

  const cnt = await db.select<{ c: number }[]>(
    "SELECT COUNT(*) AS c FROM Sale WHERE status = 'COMPLETED' AND at >= $1 AND at <= $2",
    [open, close],
  );
  const salesCount = cnt[0]?.c ?? 0;

  const movements = await db.select<CashMovementRow[]>(
    `SELECT cm.id, cm.at, cm.type, cm.amount, cm.note, u.name AS userName
     FROM CashMovement cm LEFT JOIN User u ON u.id = cm.userId
     WHERE cm.sessionId = $1 ORDER BY cm.at DESC`,
    [session.id],
  );

  const liveExpected = session.openingFloat + cashSales + cashIn - cashOut;
  const expectedCash = session.expectedCash ?? liveExpected;
  const variance = session.countedCash == null ? null : session.countedCash - expectedCash;

  return { session, cashSales, cashIn, cashOut, expectedCash, variance, salesCount, byMethod, movements };
}

type CashSlice = Pick<
  Repo,
  | "openCashSession"
  | "getActiveCashSession"
  | "addCashMovement"
  | "closeCashSession"
  | "listCashSessions"
  | "getCashSessionSummary"
>;

/** Shift / sesi kas: buka-tutup, kas masuk/keluar, dan rekap laci. */
export function createCashRepo({ db }: SqliteContext): CashSlice {
  return {
    // ---- Shift / sesi kas ----
    async openCashSession(input: OpenCashSessionInput): Promise<string> {
      const active = await db.select<{ id: string }[]>(
        "SELECT id FROM CashSession WHERE status = 'OPEN' LIMIT 1",
      );
      if (active[0])
        throw new Error("Masih ada shift terbuka. Tutup dulu sebelum membuka yang baru.");
      const id = uid();
      await db.execute(
        "INSERT INTO CashSession (id, openedAt, openedBy, openingFloat, status, note) VALUES ($1, $2, $3, $4, 'OPEN', $5)",
        [id, nowIso(), input.userId ?? null, Math.max(0, Math.round(input.openingFloat || 0)), input.note ?? null],
      );
      return id;
    },

    async getActiveCashSession(): Promise<CashSessionSummary | null> {
      const rows = await db.select<CashSession[]>(
        `${CASH_SESSION_SELECT} WHERE cs.status = 'OPEN' LIMIT 1`,
      );
      return rows[0] ? buildCashSummary(db, rows[0]) : null;
    },

    async addCashMovement(input: AddCashMovementInput): Promise<void> {
      const active = await db.select<{ id: string }[]>(
        "SELECT id FROM CashSession WHERE status = 'OPEN' LIMIT 1",
      );
      if (!active[0]) throw new Error("Belum ada shift terbuka");
      const amt = Math.round(input.amount || 0);
      if (amt <= 0) throw new Error("Nominal harus lebih dari nol");
      await db.execute(
        "INSERT INTO CashMovement (id, sessionId, at, type, amount, note, userId) VALUES ($1, $2, $3, $4, $5, $6, $7)",
        [uid(), active[0].id, nowIso(), input.type, amt, input.note ?? null, input.userId ?? null],
      );
    },

    async closeCashSession(input: CloseCashSessionInput): Promise<void> {
      const rows = await db.select<CashSession[]>(
        `${CASH_SESSION_SELECT} WHERE cs.status = 'OPEN' LIMIT 1`,
      );
      if (!rows[0]) throw new Error("Belum ada shift terbuka");
      const summary = await buildCashSummary(db, rows[0]);
      const counted = Math.max(0, Math.round(input.countedCash || 0));
      await db.execute(
        "UPDATE CashSession SET status = 'CLOSED', closedAt = $1, closedBy = $2, countedCash = $3, expectedCash = $4, note = COALESCE($5, note) WHERE id = $6",
        [nowIso(), input.userId ?? null, counted, summary.expectedCash, input.note ?? null, rows[0].id],
      );
    },

    async listCashSessions(limit = 50): Promise<CashSession[]> {
      return db.select<CashSession[]>(
        `${CASH_SESSION_SELECT} ORDER BY cs.openedAt DESC LIMIT $1`,
        [limit],
      );
    },

    async getCashSessionSummary(id: string): Promise<CashSessionSummary | null> {
      const rows = await db.select<CashSession[]>(`${CASH_SESSION_SELECT} WHERE cs.id = $1`, [id]);
      return rows[0] ? buildCashSummary(db, rows[0]) : null;
    },
  };
}
