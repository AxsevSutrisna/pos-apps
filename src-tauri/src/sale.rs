// Penulisan penjualan secara ATOMIK (satu transaksi SQLite).
//
// Latar: tauri-plugin-sql memakai connection pool, sehingga BEGIN/COMMIT yang
// dikirim sebagai pemanggilan db.execute() terpisah dari TypeScript tidak
// terjamin berjalan pada koneksi yang sama. Command ini mengambil pool milik
// plugin (state DbInstances) lalu menjalankan semua INSERT dalam satu
// sqlx::Transaction → semua berhasil, atau tidak ada yang tersimpan sama sekali.
//
// Pembagian tugas: SEMUA logika (hitung total, nomor nota, snapshot HPP,
// validasi stok, pembuatan id) tetap di TypeScript (satu sumber kebenaran).
// Rust di sini hanya "penulis atomik" dari baris yang sudah disiapkan.

use serde::Deserialize;
use tauri_plugin_sql::{DbInstances, DbPool};

const DB_KEY: &str = "sqlite:pos.db";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaleIn {
    id: String,
    number: String,
    at: String,
    cashier_id: Option<String>,
    status: String,
    subtotal: i64,
    discount: i64,
    tax: i64,
    total: i64,
    paid: i64,
    change: i64,
    note: Option<String>,
    ref_sale_id: Option<String>,
    customer_id: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReceivableIn {
    id: String,
    customer_id: String,
    sale_id: String,
    amount: i64,
    created_at: String,
    note: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaleItemIn {
    id: String,
    sale_id: String,
    product_id: String,
    variant_id: String,
    name: String,
    qty: i64,
    price: i64,
    cost: i64,
    unit_name: String,
    unit_factor: i64,
    discount: i64,
    line_total: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MovementIn {
    id: String,
    product_id: String,
    variant_id: String,
    warehouse_id: String,
    #[serde(rename = "type")]
    kind: String,
    qty: i64,
    #[serde(rename = "ref")]
    reference: Option<String>,
    at: String,
    user_id: Option<String>,
}

/// Tulis baris StockMovement memakai tipe yang disertakan payload (SALE/RETURN/…).
async fn insert_movement(
    tx: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
    m: &MovementIn,
) -> Result<(), String> {
    sqlx::query(
        "INSERT INTO StockMovement (id, productId, variantId, warehouseId, type, qty, ref, at, userId) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(m.id.clone())
    .bind(m.product_id.clone())
    .bind(m.variant_id.clone())
    .bind(m.warehouse_id.clone())
    .bind(m.kind.clone())
    .bind(m.qty)
    .bind(m.reference.clone())
    .bind(m.at.clone())
    .bind(m.user_id.clone())
    .execute(&mut **tx)
    .await
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PaymentIn {
    id: String,
    sale_id: String,
    method: String,
    amount: i64,
    at: String,
}

#[derive(Deserialize)]
pub struct CreateSalePayload {
    sale: SaleIn,
    items: Vec<SaleItemIn>,
    movements: Vec<MovementIn>,
    payments: Vec<PaymentIn>,
    #[serde(default)]
    receivable: Option<ReceivableIn>,
}

/// Tulis satu penjualan (Sale + SaleItem + StockMovement + Payment) atomik.
/// Baris sudah lengkap & tervalidasi di sisi TypeScript. Mengembalikan Err
/// (pesan string) bila transaksi gagal; frontend menampilkannya ke kasir.
#[tauri::command]
pub async fn create_sale_tx(
    db_instances: tauri::State<'_, DbInstances>,
    payload: CreateSalePayload,
) -> Result<(), String> {
    let instances = db_instances.0.read().await;
    let pool = match instances.get(DB_KEY) {
        Some(DbPool::Sqlite(pool)) => pool,
        _ => return Err("Database SQLite belum dimuat".into()),
    };

    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;

    let s = &payload.sale;
    sqlx::query(
        "INSERT INTO Sale (id, number, at, cashierId, status, subtotal, discount, tax, total, paid, change, note, refSaleId, customerId) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(s.id.clone())
    .bind(s.number.clone())
    .bind(s.at.clone())
    .bind(s.cashier_id.clone())
    .bind(s.status.clone())
    .bind(s.subtotal)
    .bind(s.discount)
    .bind(s.tax)
    .bind(s.total)
    .bind(s.paid)
    .bind(s.change)
    .bind(s.note.clone())
    .bind(s.ref_sale_id.clone())
    .bind(s.customer_id.clone())
    .execute(&mut *tx)
    .await
    .map_err(|e| e.to_string())?;

    for it in &payload.items {
        sqlx::query(
            "INSERT INTO SaleItem (id, saleId, productId, variantId, name, qty, price, cost, unitName, unitFactor, discount, lineTotal) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(it.id.clone())
        .bind(it.sale_id.clone())
        .bind(it.product_id.clone())
        .bind(it.variant_id.clone())
        .bind(it.name.clone())
        .bind(it.qty)
        .bind(it.price)
        .bind(it.cost)
        .bind(it.unit_name.clone())
        .bind(it.unit_factor)
        .bind(it.discount)
        .bind(it.line_total)
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;
    }

    for m in &payload.movements {
        insert_movement(&mut tx, m).await?;
    }

    for p in &payload.payments {
        sqlx::query("INSERT INTO Payment (id, saleId, method, amount, at) VALUES (?, ?, ?, ?, ?)")
            .bind(p.id.clone())
            .bind(p.sale_id.clone())
            .bind(p.method.clone())
            .bind(p.amount)
            .bind(p.at.clone())
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;
    }

    // Piutang (kasbon) bila penjualan kredit — atomik bersama penjualannya.
    if let Some(r) = &payload.receivable {
        sqlx::query(
            "INSERT INTO Receivable (id, customerId, saleId, amount, paidAmount, status, createdAt, note) \
             VALUES (?, ?, ?, ?, 0, 'OPEN', ?, ?)",
        )
        .bind(r.id.clone())
        .bind(r.customer_id.clone())
        .bind(r.sale_id.clone())
        .bind(r.amount)
        .bind(r.created_at.clone())
        .bind(r.note.clone())
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;
    }

    tx.commit().await.map_err(|e| e.to_string())?;
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoidSalePayload {
    sale_id: String,
    note: Option<String>,
    movements: Vec<MovementIn>,
}

/// Batalkan (VOID) satu penjualan COMPLETED secara atomik: ubah status menjadi
/// VOID lalu tulis mutasi stok pengembalian (stok masuk kembali). Hanya transaksi
/// berstatus COMPLETED yang bisa divoid — bila bukan, tak ada yang berubah.
#[tauri::command]
pub async fn void_sale_tx(
    db_instances: tauri::State<'_, DbInstances>,
    payload: VoidSalePayload,
) -> Result<(), String> {
    let instances = db_instances.0.read().await;
    let pool = match instances.get(DB_KEY) {
        Some(DbPool::Sqlite(pool)) => pool,
        _ => return Err("Database SQLite belum dimuat".into()),
    };

    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;

    let res = sqlx::query("UPDATE Sale SET status = 'VOID', note = ? WHERE id = ? AND status = 'COMPLETED'")
        .bind(payload.note.clone())
        .bind(payload.sale_id.clone())
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;
    if res.rows_affected() == 0 {
        return Err("Transaksi tidak dapat divoid (mungkin sudah void atau diretur)".into());
    }

    for m in &payload.movements {
        insert_movement(&mut tx, m).await?;
    }

    tx.commit().await.map_err(|e| e.to_string())?;
    Ok(())
}
