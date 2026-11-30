// Transfer stok antar gudang ATOMIK: StockTransfer + items + StockMovement
// (TRANSFER) keluar di gudang asal & masuk di gudang tujuan. Stok global & HPP
// tidak berubah. Perhitungan/validasi di TypeScript; Rust menulis.

use serde::Deserialize;
use tauri_plugin_sql::{DbInstances, DbPool};

const DB_KEY: &str = "sqlite:pos.db";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransferIn {
    id: String,
    number: String,
    from_warehouse_id: String,
    to_warehouse_id: String,
    at: String,
    note: Option<String>,
    user_id: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransferItemIn {
    id: String,
    transfer_id: String,
    product_id: String,
    variant_id: String,
    name: String,
    qty: i64,
    unit_name: String,
    unit_factor: i64,
    base_qty: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MovementIn {
    id: String,
    product_id: String,
    variant_id: String,
    warehouse_id: String,
    qty: i64,
    #[serde(rename = "ref")]
    reference: Option<String>,
    at: String,
    user_id: Option<String>,
}

#[derive(Deserialize)]
pub struct CreateTransferPayload {
    transfer: TransferIn,
    items: Vec<TransferItemIn>,
    movements: Vec<MovementIn>,
}

#[tauri::command]
pub async fn create_transfer_tx(
    db_instances: tauri::State<'_, DbInstances>,
    payload: CreateTransferPayload,
) -> Result<(), String> {
    let instances = db_instances.0.read().await;
    let pool = match instances.get(DB_KEY) {
        Some(DbPool::Sqlite(pool)) => pool,
        _ => return Err("Database SQLite belum dimuat".into()),
    };

    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;

    let t = &payload.transfer;
    sqlx::query(
        "INSERT INTO StockTransfer (id, number, fromWarehouseId, toWarehouseId, at, status, note, userId) \
         VALUES (?, ?, ?, ?, ?, 'COMPLETED', ?, ?)",
    )
    .bind(t.id.clone())
    .bind(t.number.clone())
    .bind(t.from_warehouse_id.clone())
    .bind(t.to_warehouse_id.clone())
    .bind(t.at.clone())
    .bind(t.note.clone())
    .bind(t.user_id.clone())
    .execute(&mut *tx)
    .await
    .map_err(|e| e.to_string())?;

    for it in &payload.items {
        sqlx::query(
            "INSERT INTO StockTransferItem (id, transferId, productId, variantId, name, qty, unitName, unitFactor, baseQty) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(it.id.clone())
        .bind(it.transfer_id.clone())
        .bind(it.product_id.clone())
        .bind(it.variant_id.clone())
        .bind(it.name.clone())
        .bind(it.qty)
        .bind(it.unit_name.clone())
        .bind(it.unit_factor)
        .bind(it.base_qty)
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;
    }

    for m in &payload.movements {
        sqlx::query(
            "INSERT INTO StockMovement (id, productId, variantId, warehouseId, type, qty, ref, at, userId) \
             VALUES (?, ?, ?, ?, 'TRANSFER', ?, ?, ?, ?)",
        )
        .bind(m.id.clone())
        .bind(m.product_id.clone())
        .bind(m.variant_id.clone())
        .bind(m.warehouse_id.clone())
        .bind(m.qty)
        .bind(m.reference.clone())
        .bind(m.at.clone())
        .bind(m.user_id.clone())
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;
    }

    tx.commit().await.map_err(|e| e.to_string())?;
    Ok(())
}
