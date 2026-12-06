import { describe, expect, it } from "vitest";
import { fefoRemaining, sortFefo, type BatchLike } from "./batch";

function b(id: string, expiryDate: string | null, qty: number, createdAt = "2026-01-01T00:00:00Z"): BatchLike {
  return { id, expiryDate, qty, createdAt };
}

describe("sortFefo", () => {
  it("kedaluwarsa terdekat dulu, tanpa tanggal di akhir", () => {
    const order = sortFefo([
      b("c", null, 1),
      b("a", "2026-03-01", 1),
      b("b", "2026-02-01", 1),
    ]).map((x) => x.id);
    expect(order).toEqual(["b", "a", "c"]);
  });
});

describe("fefoRemaining", () => {
  const batches = [
    b("old", "2026-02-01", 10, "2026-01-01T00:00:00Z"),
    b("new", "2026-05-01", 10, "2026-01-02T00:00:00Z"),
  ];

  it("stok penuh → semua batch utuh", () => {
    const r = fefoRemaining(batches, 20);
    expect(r.get("old")).toBe(10);
    expect(r.get("new")).toBe(10);
  });

  it("stok berkurang → batch kedaluwarsa terdekat terpotong duluan", () => {
    const r = fefoRemaining(batches, 12); // 8 terpakai
    expect(r.get("old")).toBe(2); // 10 - 8
    expect(r.get("new")).toBe(10);
  });

  it("stok habis → semua sisa 0", () => {
    const r = fefoRemaining(batches, 0);
    expect(r.get("old")).toBe(0);
    expect(r.get("new")).toBe(0);
  });

  it("stok melebihi total batch → batch utuh (ada stok non-batch)", () => {
    const r = fefoRemaining(batches, 50);
    expect(r.get("old")).toBe(10);
    expect(r.get("new")).toBe(10);
  });

  it("konsumsi melewati satu batch penuh ke batch berikutnya", () => {
    const r = fefoRemaining(batches, 5); // 15 terpakai → old habis (10), new -5
    expect(r.get("old")).toBe(0);
    expect(r.get("new")).toBe(5);
  });
});
