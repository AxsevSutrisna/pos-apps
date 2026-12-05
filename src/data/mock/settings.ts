import { mergePrintPrefs, mergeReceiptConfig } from "@/domain/types";
import type { PrinterConfig, PrintPrefs, ReceiptConfig, StoreInfo } from "@/domain/types";
import type { Repo } from "../repo";
import type { Store } from "../mock-repo";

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
  | "backupDatabase"
  | "restoreDatabase"
>;

export interface MockSettingsContext {
  db: Store;
  persistSettings: () => void;
}

/**
 * Pengaturan toko/printer/struk untuk mode mock (in-memory + localStorage) dan
 * cadangan/pulihkan yang hanya tersedia di desktop (mock melempar error).
 */
export function createMockSettingsRepo({
  db,
  persistSettings,
}: MockSettingsContext): SettingsSlice {
  return {
    async getStore() {
      return db.store;
    },

    async setStore(info: StoreInfo) {
      db.store = {
        name: info.name.trim() || "Toko",
        address: info.address?.trim() || undefined,
        phone: info.phone?.trim() || undefined,
      };
      persistSettings();
    },

    async getPrinterConfig() {
      return db.printer;
    },

    async setPrinterConfig(cfg: PrinterConfig | null) {
      db.printer = cfg
        ? {
            host: cfg.host.trim(),
            port: cfg.port || 9100,
            type: cfg.type,
            openDrawer: cfg.openDrawer,
          }
        : null;
      persistSettings();
    },

    async getReceiptConfig() {
      return db.receipt;
    },

    async setReceiptConfig(cfg: ReceiptConfig) {
      db.receipt = mergeReceiptConfig(cfg);
      persistSettings();
    },

    async getPrintPrefs() {
      return db.printPrefs;
    },

    async setPrintPrefs(prefs: PrintPrefs) {
      db.printPrefs = mergePrintPrefs(prefs);
      persistSettings();
    },

    async backupDatabase(): Promise<void> {
      throw new Error("Cadangan data hanya tersedia di aplikasi desktop");
    },
    async restoreDatabase(): Promise<void> {
      throw new Error("Pulihkan data hanya tersedia di aplikasi desktop");
    },
  };
}
