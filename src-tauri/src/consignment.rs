// Konsinyasi / titip jual ATOMIK.
//  - create_consignment_tx: Consignment + ConsignmentItem + StockMovement(PURCHASE)
//    + update HPP rata-rata (nilai dihitung di TypeScript). TIDAK membuat Purchase/hutang.
//  - settle_consignment_tx: StockMovement(RETURN) untuk sisa yang dikembalikan +
//    update qtyReturned/qtySold + Payable (hutang) untuk unit terjual + status SETTLED.

use serde::Deserialize;
use tauri_plugin_sql::{DbInstances, DbPool};

const DB_KEY: &str = "sqlite:pos.db";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConsignmentIn {
    id: String,
    number: String,
    supplier_id: Option<String>,
    warehouse_id: String,
    at: String,
    note: Option<String>,
    user_id: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConsignmentItemIn {
    id: String,
    consignment_id: String,
    product_id: String,
    variant_id: String,
    name: String,
    qty: i64,
    unit_price: i64,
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
pub struct CreateConsignmentPayload {
    consignment: ConsignmentIn,
    items: Vec<ConsignmentItemIn>,
    movements: Vec<MovementIn>,
    variant_costs: Vec<VariantCostIn>,
}

#[tauri::command]
pub async fn create_consignment_tx(
    db_instances: tauri::State<'_, DbInstances>,
    payload: CreateConsignmentPayload,
) -> Result<(), String> {
    let instances = db_instances.0.read().await;
    let pool = match instances.get(DB_KEY) {
        Some(DbPool::Sqlite(pool)) => pool,
        _ => return Err("Database SQLite belum dimuat".into()),
    };

    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;

    let c = &payload.consignment;
    sqlx::query(
        "INSERT INTO Consignment (id, number, supplierId, warehouseId, at, status, note, userId) \
         VALUES (?, ?, ?, ?, ?, 'OPEN', ?, ?)",
    )
    .bind(c.id.clone())
    .bind(c.number.clone())
    .bind(c.supplier_id.clone())
    .bind(c.warehouse_id.clone())
    .bind(c.at.clone())
    .bind(c.note.clone())
    .bind(c.user_id.clone())
    .execute(&mut *tx)
    .await
    .map_err(|e| e.to_string())?;

    for it in &payload.items {
        sqlx::query(
            "INSERT INTO ConsignmentItem (id, consignmentId, productId, variantId, name, qty, unitPrice, qtyReturned, qtySold) \
             VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0)",
        )
        .bind(it.id.clone())
        .bind(it.consignment_id.clone())
        .bind(it.product_id.clone())
        .bind(it.variant_id.clone())
        .bind(it.name.clone())
        .bind(it.qty)
        .bind(it.unit_price)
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

    for v in &payload.variant_costs {
        sqlx::query("UPDATE ProductVariant SET costPrice = ? WHERE id = ?")
            .bind(v.cost_price)
            .bind(v.variant_id.clone())
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;
    }

    tx.commit().await.map_err(|e| e.to_string())?;
    Ok(())
}

// ---- Settlement ----

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettleItemIn {
    item_id: String,
    qty_returned: i64,
    qty_sold: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PayableIn {
    id: String,
    supplier_id: String,
    amount: i64,
    due_date: Option<String>,
    created_at: String,
    note: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettleConsignmentPayload {
    consignment_id: String,
    item_updates: Vec<SettleItemIn>,
    returns: Vec<MovementIn>,
    payable: Option<PayableIn>,
}

#[tauri::command]
pub async fn settle_consignment_tx(
    db_instances: tauri::State<'_, DbInstances>,
    payload: SettleConsignmentPayload,
) -> Result<(), String> {
    let instances = db_instances.0.read().await;
    let pool = match instances.get(DB_KEY) {
        Some(DbPool::Sqlite(pool)) => pool,
        _ => return Err("Database SQLite belum dimuat".into()),
    };

    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;

    // Barang sisa yang dikembalikan ke consignor → stok keluar.
    for m in &payload.returns {
        sqlx::query(
            "INSERT INTO StockMovement (id, productId, variantId, warehouseId, type, qty, ref, at, userId) \
             VALUES (?, ?, ?, ?, 'RETURN', ?, ?, ?, ?)",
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

    for u in &payload.item_updates {
        sqlx::query("UPDATE ConsignmentItem SET qtyReturned = ?, qtySold = ? WHERE id = ?")
            .bind(u.qty_returned)
            .bind(u.qty_sold)
            .bind(u.item_id.clone())
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;
    }

    // Unit terjual → hutang (Payable) ke consignor, dilunasi lewat alur Hutang Supplier.
    if let Some(pb) = &payload.payable {
        sqlx::query(
            "INSERT INTO Payable (id, supplierId, purchaseId, amount, paidAmount, status, dueDate, createdAt, note) \
             VALUES (?, ?, NULL, ?, 0, 'OPEN', ?, ?, ?)",
        )
        .bind(pb.id.clone())
        .bind(pb.supplier_id.clone())
        .bind(pb.amount)
        .bind(pb.due_date.clone())
        .bind(pb.created_at.clone())
        .bind(pb.note.clone())
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;
    }

    sqlx::query("UPDATE Consignment SET status = 'SETTLED' WHERE id = ?")
        .bind(payload.consignment_id.clone())
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;

    tx.commit().await.map_err(|e| e.to_string())?;
    Ok(())
}
