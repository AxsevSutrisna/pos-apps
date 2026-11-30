// Posting sesi stok opname ATOMIK: StockOpname + StockOpnameItem +
// StockMovement (OPNAME) untuk tiap baris berselisih — satu transaksi SQLite.
// Selisih (counted - system) dihitung di TypeScript; Rust menulis.

use serde::Deserialize;
use tauri_plugin_sql::{DbInstances, DbPool};

const DB_KEY: &str = "sqlite:pos.db";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpnameIn {
    id: String,
    number: String,
    warehouse_id: Option<String>,
    at: String,
    note: Option<String>,
    user_id: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpnameItemIn {
    id: String,
    opname_id: String,
    product_id: String,
    variant_id: String,
    name: String,
    unit_name: String,
    system_qty: i64,
    counted_qty: i64,
    diff: i64,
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
pub struct PostOpnamePayload {
    opname: OpnameIn,
    items: Vec<OpnameItemIn>,
    movements: Vec<MovementIn>,
}

#[tauri::command]
pub async fn post_opname_tx(
    db_instances: tauri::State<'_, DbInstances>,
    payload: PostOpnamePayload,
) -> Result<(), String> {
    let instances = db_instances.0.read().await;
    let pool = match instances.get(DB_KEY) {
        Some(DbPool::Sqlite(pool)) => pool,
        _ => return Err("Database SQLite belum dimuat".into()),
    };

    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;

    let o = &payload.opname;
    sqlx::query(
        "INSERT INTO StockOpname (id, number, warehouseId, at, status, note, userId) \
         VALUES (?, ?, ?, ?, 'POSTED', ?, ?)",
    )
    .bind(o.id.clone())
    .bind(o.number.clone())
    .bind(o.warehouse_id.clone())
    .bind(o.at.clone())
    .bind(o.note.clone())
    .bind(o.user_id.clone())
    .execute(&mut *tx)
    .await
    .map_err(|e| e.to_string())?;

    for it in &payload.items {
        sqlx::query(
            "INSERT INTO StockOpnameItem (id, opnameId, productId, variantId, name, unitName, systemQty, countedQty, diff) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(it.id.clone())
        .bind(it.opname_id.clone())
        .bind(it.product_id.clone())
        .bind(it.variant_id.clone())
        .bind(it.name.clone())
        .bind(it.unit_name.clone())
        .bind(it.system_qty)
        .bind(it.counted_qty)
        .bind(it.diff)
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;
    }

    for m in &payload.movements {
        sqlx::query(
            "INSERT INTO StockMovement (id, productId, variantId, warehouseId, type, qty, ref, at, userId) \
             VALUES (?, ?, ?, ?, 'OPNAME', ?, ?, ?, ?)",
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
