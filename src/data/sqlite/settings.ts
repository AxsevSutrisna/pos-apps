import { invoke } from "@tauri-apps/api/core";
import { SEED_STORE } from "@/domain/seed-data";
import {
  mergePrintPrefs,
  mergeReceiptConfig,
  mergeShiftPrefs,
  mergeTaxPrefs,
  type PrinterConfig,
  type PrintPrefs,
  type ReceiptConfig,
  type ShiftPrefs,
  type StoreInfo,
  type TaxPrefs,
} from "@/domain/types";
import type { Repo } from "../repo";
import type { SqliteContext } from "./context";

type SettingsSlice = Pick<
  Repo,
  | "getStore"
  | "setStore"
  | "getPrinterConfig"
  | "setPrinterConfig"
  | "getReceiptConfig"
  | "setReceiptConfig"
  | "getPrintPrefs"
  | "setPrintPrefs"
  | "getTaxPrefs"
  | "setTaxPrefs"
  | "getShiftPrefs"
  | "setShiftPrefs"
  | "backupDatabase"
  | "restoreDatabase"
>;

/** Pengaturan toko/printer/struk (tabel Setting) + cadangan/pulihkan DB (desktop). */
export function createSettingsRepo({ db }: SqliteContext): SettingsSlice {
  return {
    async getStore(): Promise<StoreInfo> {
      const r = await db.select<{ value: string }[]>(
        "SELECT value FROM Setting WHERE key = 'store'",
      );
      if (r[0]) {
        try {
          return JSON.parse(r[0].value) as StoreInfo;
        } catch {
          /* fallback */
        }
      }
      return SEED_STORE;
    },

    async setStore(info: StoreInfo) {
      const val = JSON.stringify({
        name: info.name.trim() || "Toko",
        address: info.address?.trim() || undefined,
        phone: info.phone?.trim() || undefined,
      });
      await db.execute(
        "INSERT INTO Setting (key, value) VALUES ('store', $1) ON CONFLICT(key) DO UPDATE SET value = $2",
        [val, val],
      );
    },

    async getPrinterConfig(): Promise<PrinterConfig | null> {
      const r = await db.select<{ value: string }[]>(
        "SELECT value FROM Setting WHERE key = 'printer'",
      );
      if (!r[0]) return null;
      try {
        return JSON.parse(r[0].value) as PrinterConfig;
      } catch {
        return null;
      }
    },

    async setPrinterConfig(cfg: PrinterConfig | null) {
      if (!cfg) {
        await db.execute("DELETE FROM Setting WHERE key = 'printer'");
        return;
      }
      const val = JSON.stringify({
        host: cfg.host.trim(),
        port: cfg.port || 9100,
        type: cfg.type,
        openDrawer: cfg.openDrawer,
      });
      await db.execute(
        "INSERT INTO Setting (key, value) VALUES ('printer', $1) ON CONFLICT(key) DO UPDATE SET value = $2",
        [val, val],
      );
    },

    async getReceiptConfig(): Promise<ReceiptConfig> {
      const r = await db.select<{ value: string }[]>(
        "SELECT value FROM Setting WHERE key = 'receipt'",
      );
      if (r[0]) {
        try {
          return mergeReceiptConfig(JSON.parse(r[0].value));
        } catch {
          /* fallback ke default */
        }
      }
      return mergeReceiptConfig(null);
    },

    async setReceiptConfig(cfg: ReceiptConfig) {
      const val = JSON.stringify(cfg);
      await db.execute(
        "INSERT INTO Setting (key, value) VALUES ('receipt', $1) ON CONFLICT(key) DO UPDATE SET value = $2",
        [val, val],
      );
    },

    async getPrintPrefs(): Promise<PrintPrefs> {
      const r = await db.select<{ value: string }[]>(
        "SELECT value FROM Setting WHERE key = 'printPrefs'",
      );
      if (r[0]) {
        try {
          return mergePrintPrefs(JSON.parse(r[0].value));
        } catch {
          /* fallback ke default */
        }
      }
      return mergePrintPrefs(null);
    },

    async setPrintPrefs(prefs: PrintPrefs) {
      const val = JSON.stringify(mergePrintPrefs(prefs));
      await db.execute(
        "INSERT INTO Setting (key, value) VALUES ('printPrefs', $1) ON CONFLICT(key) DO UPDATE SET value = $2",
        [val, val],
      );
    },

    async getTaxPrefs(): Promise<TaxPrefs> {
      const r = await db.select<{ value: string }[]>(
        "SELECT value FROM Setting WHERE key = 'taxPrefs'",
      );
      if (r[0]) {
        try {
          return mergeTaxPrefs(JSON.parse(r[0].value));
        } catch {
          /* fallback ke default */
        }
      }
      return mergeTaxPrefs(null);
    },

    async setTaxPrefs(prefs: TaxPrefs) {
      const val = JSON.stringify(mergeTaxPrefs(prefs));
      await db.execute(
        "INSERT INTO Setting (key, value) VALUES ('taxPrefs', $1) ON CONFLICT(key) DO UPDATE SET value = $2",
        [val, val],
      );
    },

    async getShiftPrefs(): Promise<ShiftPrefs> {
      const r = await db.select<{ value: string }[]>(
        "SELECT value FROM Setting WHERE key = 'shiftPrefs'",
      );
      if (r[0]) {
        try {
          return mergeShiftPrefs(JSON.parse(r[0].value));
        } catch {
          /* fallback ke default */
        }
      }
      return mergeShiftPrefs(null);
    },

    async setShiftPrefs(prefs: ShiftPrefs) {
      const val = JSON.stringify(mergeShiftPrefs(prefs));
      await db.execute(
        "INSERT INTO Setting (key, value) VALUES ('shiftPrefs', $1) ON CONFLICT(key) DO UPDATE SET value = $2",
        [val, val],
      );
    },

    // ---- Cadangan & pulihkan database (command Rust) ----
    async backupDatabase(dest: string): Promise<void> {
      await invoke("backup_database", { dest });
    },
    async restoreDatabase(src: string): Promise<void> {
      await invoke("restore_database", { src });
    },
  };
}
