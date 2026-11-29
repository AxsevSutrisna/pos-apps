// Penerimaan barang (goods receipt) ATOMIK: Purchase + PurchaseItem +
// StockMovement (PURCHASE) + update HPP rata-rata (moving average) varian — semua
// dalam satu transaksi SQLite. Perhitungan rata-rata bergerak dilakukan di
// TypeScript (baca stok/HPP terkini), Rust hanya penulis atomik dari baris siap-pakai.

use serde::Deserialize;
use tauri_plugin_sql::{DbInstances, DbPool};

const DB_KEY: &str = "sqlite:pos.db";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PurchaseIn {
    id: String,
    number: String,
    supplier_id: Option<String>,
    warehouse_id: String,
    at: String,
    total: i64,
    note: Option<String>,
    user_id: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PurchaseItemIn {
    id: String,
    purchase_id: String,
    product_id: String,
    variant_id: String,
    name: String,
    qty: i64,
    unit_name: String,
    unit_factor: i64,
    unit_cost: i64,
    line_total: i64,
    avg_cost_after: i64,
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
#[serde(rename_all = "camelCase")]
pub struct VariantCostIn {
    variant_id: String,
    cost_price: i64,
}

#[derive(Deserialize)]
pub struct CreatePurchasePayload {
    purchase: PurchaseIn,
    items: Vec<PurchaseItemIn>,
    movements: Vec<MovementIn>,
    variant_costs: Vec<VariantCostIn>,
}

#[tauri::command]
pub async fn create_purchase_tx(
    db_instances: tauri::State<'_, DbInstances>,
    payload: CreatePurchasePayload,
) -> Result<(), String> {
    let instances = db_instances.0.read().await;
    let pool = match instances.get(DB_KEY) {
        Some(DbPool::Sqlite(pool)) => pool,
        _ => return Err("Database SQLite belum dimuat".into()),
    };

    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;

    let p = &payload.purchase;
    sqlx::query(
        "INSERT INTO Purchase (id, number, supplierId, warehouseId, at, status, total, note, userId) \
         VALUES (?, ?, ?, ?, ?, 'COMPLETED', ?, ?, ?)",
    )
    .bind(p.id.clone())
    .bind(p.number.clone())
    .bind(p.supplier_id.clone())
    .bind(p.warehouse_id.clone())
    .bind(p.at.clone())
    .bind(p.total)
    .bind(p.note.clone())
    .bind(p.user_id.clone())
    .execute(&mut *tx)
    .await
    .map_err(|e| e.to_string())?;

    for it in &payload.items {
        sqlx::query(
            "INSERT INTO PurchaseItem (id, purchaseId, productId, variantId, name, qty, unitName, unitFactor, unitCost, lineTotal, avgCostAfter) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(it.id.clone())
        .bind(it.purchase_id.clone())
        .bind(it.product_id.clone())
        .bind(it.variant_id.clone())
        .bind(it.name.clone())
        .bind(it.qty)
        .bind(it.unit_name.clone())
        .bind(it.unit_factor)
        .bind(it.unit_cost)
        .bind(it.line_total)
        .bind(it.avg_cost_after)
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;
    }

    for m in &payload.movements {
        sqlx::query(
            "INSERT INTO StockMovement (id, productId, variantId, warehouseId, type, qty, ref, at, userId) \
             VALUES (?, ?, ?, ?, 'PURCHASE', ?, ?, ?, ?)",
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

    for c in &payload.variant_costs {
        sqlx::query("UPDATE ProductVariant SET costPrice = ? WHERE id = ?")
            .bind(c.cost_price)
            .bind(c.variant_id.clone())
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;
    }

    tx.commit().await.map_err(|e| e.to_string())?;
    Ok(())
}
