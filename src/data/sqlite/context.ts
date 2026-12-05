import type Database from "@tauri-apps/plugin-sql";

/**
 * Konteks yang dibagikan ke setiap slice repo SQLite. Slice (mis. settings,
 * catalog) menerima `db` + helper bersama, lalu mengembalikan sebagian method
 * `Repo`; hasilnya dikomposisikan di `sqlite-repo.ts`.
 */
export interface SqliteContext {
  db: Database;
}
