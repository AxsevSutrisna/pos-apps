import { describe, it, expect } from "vitest";
import {
  invoiceNumber,
  opnameNumber,
  purchaseNumber,
  purchaseOrderNumber,
  purchaseReturnNumber,
  transferNumber,
} from "./format";

// Tanggal lokal; hindari zona waktu agar `ymd` deterministik.
const d = new Date(2026, 11, 5); // 5 Desember 2026

describe("format / nomor dokumen", () => {
  it("nota penjualan 4 digit", () => {
    expect(invoiceNumber(d, 7)).toBe("INV-20261205-0007");
  });

  it("pembelian 3 digit", () => {
    expect(purchaseNumber(d, 7)).toBe("PB-20261205-007");
  });

  it("pesanan pembelian", () => {
    expect(purchaseOrderNumber(d, 12)).toBe("PO-20261205-012");
  });

  it("opname", () => {
    expect(opnameNumber(d, 1)).toBe("OP-20261205-001");
  });

  it("retur pembelian", () => {
    expect(purchaseReturnNumber(d, 3)).toBe("RB-20261205-003");
  });

  it("transfer gudang", () => {
    expect(transferNumber(d, 4)).toBe("TF-20261205-004");
  });
});
