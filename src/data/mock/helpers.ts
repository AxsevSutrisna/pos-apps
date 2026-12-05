export const uid = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36);

// Id gudang default dari migrasi 0004 (dipakai saat belum ada pilihan gudang).
export const DEFAULT_WAREHOUSE_ID = "wh-default";
