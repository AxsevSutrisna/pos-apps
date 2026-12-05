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
import type { Store } from "../mock-repo";
import { uid } from "./helpers";

type MockCashSessionRow = Store["cashSessions"][number];

export interface MockCashContext {
  db: Store;
}

// Rekap satu sesi kas dari data in-memory (mirror buildCashSummary SQLite).
function mockCashSummary(db: Store, session: MockCashSessionRow): CashSessionSummary {
  const nameOf = (id: string | null) => db.users.find((u) => u.id === id)?.name ?? null;
  const open = new Date(session.openedAt).getTime();
  const close = session.closedAt ? new Date(session.closedAt).getTime() : Date.now();

  const methodMap = new Map<PayMethod, { amount: number; count: number }>();
  for (const p of db.payments) {
    const sale = db.sales.find((s) => s.id === p.saleId);
    if (!sale || (sale.status !== "COMPLETED" && sale.status !== "RETURNED")) continue;
    const t = new Date(p.at).getTime();
    if (t < open || t > close) continue;
    const m = methodMap.get(p.method) ?? { amount: 0, count: 0 };
    m.amount += p.amount;
    m.count += 1;
    methodMap.set(p.method, m);
  }
  const byMethod = [...methodMap.entries()].map(([method, v]) => ({
    method,
    amount: v.amount,
    count: v.count,
  }));
  const cashSales = methodMap.get("CASH")?.amount ?? 0;

  const sessMoves = db.cashMovements.filter((m) => m.sessionId === session.id);
  const cashIn = sessMoves.filter((m) => m.type === "CASH_IN").reduce((s, m) => s + m.amount, 0);
  const cashOut = sessMoves.filter((m) => m.type === "CASH_OUT").reduce((s, m) => s + m.amount, 0);
  const movements: CashMovementRow[] = sessMoves
    .slice()
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
    .map((m) => ({
      id: m.id,
      at: m.at,
      type: m.type,
      amount: m.amount,
      note: m.note,
      userName: nameOf(m.userId),
    }));

  const salesCount = db.sales.filter((s) => {
    if (s.status !== "COMPLETED") return false;
    const t = new Date(s.at).getTime();
    return t >= open && t <= close;
  }).length;

  const liveExpected = session.openingFloat + cashSales + cashIn - cashOut;
  const expectedCash = session.expectedCash ?? liveExpected;
  const variance = session.countedCash == null ? null : session.countedCash - expectedCash;

  const sessionOut: CashSession = {
    id: session.id,
    openedAt: session.openedAt,
    openedByName: nameOf(session.openedBy),
    openingFloat: session.openingFloat,
    closedAt: session.closedAt,
    closedByName: nameOf(session.closedBy),
    countedCash: session.countedCash,
    expectedCash: session.expectedCash,
    status: session.status,
    note: session.note,
  };
  return { session: sessionOut, cashSales, cashIn, cashOut, expectedCash, variance, salesCount, byMethod, movements };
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
export function createMockCashRepo({ db }: MockCashContext): CashSlice {
  return {
    // ---- Shift / sesi kas ----
    async openCashSession(input: OpenCashSessionInput): Promise<string> {
      if (db.cashSessions.some((s) => s.status === "OPEN"))
        throw new Error("Masih ada shift terbuka. Tutup dulu sebelum membuka yang baru.");
      const id = uid();
      db.cashSessions.push({
        id,
        openedAt: new Date().toISOString(),
        openedBy: input.userId ?? null,
        openingFloat: Math.max(0, Math.round(input.openingFloat || 0)),
        closedAt: null,
        closedBy: null,
        countedCash: null,
        expectedCash: null,
        status: "OPEN",
        note: input.note ?? null,
      });
      return id;
    },

    async getActiveCashSession(): Promise<CashSessionSummary | null> {
      const s = db.cashSessions.find((x) => x.status === "OPEN");
      return s ? mockCashSummary(db, s) : null;
    },

    async addCashMovement(input: AddCashMovementInput): Promise<void> {
      const s = db.cashSessions.find((x) => x.status === "OPEN");
      if (!s) throw new Error("Belum ada shift terbuka");
      const amt = Math.round(input.amount || 0);
      if (amt <= 0) throw new Error("Nominal harus lebih dari nol");
      db.cashMovements.push({
        id: uid(),
        sessionId: s.id,
        at: new Date().toISOString(),
        type: input.type,
        amount: amt,
        note: input.note ?? null,
        userId: input.userId ?? null,
      });
    },

    async closeCashSession(input: CloseCashSessionInput): Promise<void> {
      const s = db.cashSessions.find((x) => x.status === "OPEN");
      if (!s) throw new Error("Belum ada shift terbuka");
      const summary = mockCashSummary(db, s);
      s.status = "CLOSED";
      s.closedAt = new Date().toISOString();
      s.closedBy = input.userId ?? null;
      s.countedCash = Math.max(0, Math.round(input.countedCash || 0));
      s.expectedCash = summary.expectedCash;
      if (input.note) s.note = input.note;
    },

    async listCashSessions(limit = 50): Promise<CashSession[]> {
      return db.cashSessions
        .slice()
        .sort((a, b) => new Date(b.openedAt).getTime() - new Date(a.openedAt).getTime())
        .slice(0, limit)
        .map((s) => mockCashSummary(db, s).session);
    },

    async getCashSessionSummary(id: string): Promise<CashSessionSummary | null> {
      const s = db.cashSessions.find((x) => x.id === id);
      return s ? mockCashSummary(db, s) : null;
    },
  };
}
