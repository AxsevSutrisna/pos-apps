// Cadangkan & pulihkan database lokal (pos.db). Penting untuk aplikasi single-PC
// offline: tak ada cloud sebagai backup, jadi pengguna harus bisa menyimpan &
// memulihkan datanya sendiri.
//
// Backup: `VACUUM INTO` menghasilkan salinan DB yang konsisten (menangani WAL)
// tanpa menutup koneksi. Restore: ATTACH file cadangan lalu salin isi semua
// tabel ke DB aktif dalam satu transaksi, sehingga tak perlu menukar file di
// bawah pool yang sedang terbuka (frontend cukup me-reload setelah berhasil).

use sqlx::Row;
use tauri_plugin_sql::{DbInstances, DbPool};

const DB_KEY: &str = "sqlite:pos.db";

/// Salin database aktif ke `dest` (hasil dialog "Simpan sebagai").
#[tauri::command]
pub async fn backup_database(
    db_instances: tauri::State<'_, DbInstances>,
    dest: String,
) -> Result<(), String> {
    let instances = db_instances.0.read().await;
    let pool = match instances.get(DB_KEY) {
        Some(DbPool::Sqlite(pool)) => pool,
        _ => return Err("Database SQLite belum dimuat".into()),
    };

    // VACUUM INTO menolak file yang sudah ada — dialog simpan sudah meminta
    // konfirmasi timpa, jadi kita hapus dulu bila ada.
    if std::path::Path::new(&dest).exists() {
        std::fs::remove_file(&dest).map_err(|e| format!("Gagal menimpa berkas: {e}"))?;
    }

    sqlx::query("VACUUM INTO ?")
        .bind(&dest)
        .execute(pool)
        .await
        .map_err(|e| format!("Gagal membuat cadangan: {e}"))?;
    Ok(())
}

/// Pulihkan database dari file cadangan `src`. Isi DB aktif DIGANTI seluruhnya.
/// Memvalidasi file cadangan berisi tabel inti sebelum menghapus apa pun.
#[tauri::command]
pub async fn restore_database(
    db_instances: tauri::State<'_, DbInstances>,
    src: String,
) -> Result<(), String> {
    if !std::path::Path::new(&src).exists() {
        return Err("Berkas cadangan tidak ditemukan".into());
    }
    let instances = db_instances.0.read().await;
    let pool = match instances.get(DB_KEY) {
        Some(DbPool::Sqlite(pool)) => pool,
        _ => return Err("Database SQLite belum dimuat".into()),
    };

    let mut conn = pool.acquire().await.map_err(|e| e.to_string())?;

    // PRAGMA foreign_keys harus diubah DI LUAR transaksi (no-op di dalam txn).
    sqlx::query("PRAGMA foreign_keys = OFF")
        .execute(&mut *conn)
        .await
        .map_err(|e| e.to_string())?;
    sqlx::query("ATTACH DATABASE ? AS backup")
        .bind(&src)
        .execute(&mut *conn)
        .await
        .map_err(|e| format!("Gagal membuka berkas cadangan: {e}"))?;

    // Jalankan pemulihan; apa pun hasilnya, lepaskan attach di akhir.
    let result = do_restore(&mut conn).await;

    let _ = sqlx::query("PRAGMA foreign_keys = ON").execute(&mut *conn).await;
    let _ = sqlx::query("DETACH DATABASE backup").execute(&mut *conn).await;

    result
}

async fn do_restore(conn: &mut sqlx::SqliteConnection) -> Result<(), String> {
    // Validasi: berkas cadangan harus berisi tabel inti (hindari menimpa data
    // dengan berkas asing/kosong yang kebetulan berupa SQLite).
    let core: i64 = sqlx::query(
        "SELECT COUNT(*) AS c FROM backup.sqlite_master \
         WHERE type = 'table' AND name IN ('Sale', 'Product', 'ProductVariant', 'Setting')",
    )
    .fetch_one(&mut *conn)
    .await
    .map_err(|e| e.to_string())?
    .get::<i64, _>("c");
    if core < 4 {
        return Err("Berkas ini bukan cadangan POS yang valid".into());
    }

    // Daftar tabel dari cadangan (lewati tabel internal sqlite_% dan _sqlx_%).
    let rows = sqlx::query(
        "SELECT name FROM backup.sqlite_master \
         WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '\\_%' ESCAPE '\\'",
    )
    .fetch_all(&mut *conn)
    .await
    .map_err(|e| e.to_string())?;
    let tables: Vec<String> = rows.iter().map(|r| r.get::<String, _>("name")).collect();

    sqlx::query("BEGIN").execute(&mut *conn).await.map_err(|e| e.to_string())?;
    for t in &tables {
        // Hanya izinkan identifier aman (tabel kita semua alnum/underscore).
        if !t.chars().all(|c| c.is_alphanumeric() || c == '_') {
            continue;
        }
        let del = format!("DELETE FROM main.\"{t}\"");
        let ins = format!("INSERT INTO main.\"{t}\" SELECT * FROM backup.\"{t}\"");
        if let Err(e) = sqlx::query(&del).execute(&mut *conn).await {
            let _ = sqlx::query("ROLLBACK").execute(&mut *conn).await;
            return Err(format!("Gagal memulihkan tabel {t}: {e}"));
        }
        if let Err(e) = sqlx::query(&ins).execute(&mut *conn).await {
            let _ = sqlx::query("ROLLBACK").execute(&mut *conn).await;
            return Err(format!("Gagal memulihkan tabel {t}: {e}"));
        }
    }
    sqlx::query("COMMIT").execute(&mut *conn).await.map_err(|e| e.to_string())?;
    Ok(())
}
