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
    po_id: Option<String>,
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
#[serde(rename_all = "camelCase")]
pub struct StockBatchIn {
    id: String,
    variant_id: String,
    batch_no: Option<String>,
    expiry_date: Option<String>,
    qty: i64,
    note: Option<String>,
    created_at: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PayableIn {
    id: String,
    supplier_id: String,
    purchase_id: String,
    amount: i64,
    due_date: Option<String>,
    created_at: String,
    note: Option<String>,
}

#[derive(Deserialize)]
pub struct CreatePurchasePayload {
    purchase: PurchaseIn,
    items: Vec<PurchaseItemIn>,
    movements: Vec<MovementIn>,
    variant_costs: Vec<VariantCostIn>,
    // Batch/kedaluwarsa opsional per penerimaan (default kosong agar kompatibel).
    #[serde(default)]
    batches: Vec<StockBatchIn>,
    // Hutang supplier bila pembelian kredit/tempo (default kosong).
    #[serde(default)]
    payable: Option<PayableIn>,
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
        "INSERT INTO Purchase (id, number, supplierId, warehouseId, at, status, total, note, userId, poId) \
         VALUES (?, ?, ?, ?, ?, 'COMPLETED', ?, ?, ?, ?)",
    )
    .bind(p.id.clone())
    .bind(p.number.clone())
    .bind(p.supplier_id.clone())
    .bind(p.warehouse_id.clone())
    .bind(p.at.clone())
    .bind(p.total)
    .bind(p.note.clone())
    .bind(p.user_id.clone())
    .bind(p.po_id.clone())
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

    // Batch & tanggal kedaluwarsa (bila kasir mengisi) — informatif, 1 baris per item.
    for b in &payload.batches {
        sqlx::query(
            "INSERT INTO StockBatch (id, variantId, batchNo, expiryDate, qty, note, createdAt) \
             VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(b.id.clone())
        .bind(b.variant_id.clone())
        .bind(b.batch_no.clone())
        .bind(b.expiry_date.clone())
        .bind(b.qty)
        .bind(b.note.clone())
        .bind(b.created_at.clone())
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;
    }

    // Hutang supplier (accounts payable) bila pembelian kredit — atomik bersama pembeliannya.
    if let Some(pb) = &payload.payable {
        sqlx::query(
            "INSERT INTO Payable (id, supplierId, purchaseId, amount, paidAmount, status, dueDate, createdAt, note) \
             VALUES (?, ?, ?, ?, 0, 'OPEN', ?, ?, ?)",
        )
        .bind(pb.id.clone())
        .bind(pb.supplier_id.clone())
        .bind(pb.purchase_id.clone())
        .bind(pb.amount)
        .bind(pb.due_date.clone())
        .bind(pb.created_at.clone())
        .bind(pb.note.clone())
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;
    }

    // Bila penerimaan berasal dari PO, tandai PO selesai diterima.
    if let Some(po_id) = &payload.purchase.po_id {
        sqlx::query("UPDATE PurchaseOrder SET status = 'RECEIVED' WHERE id = ?")
            .bind(po_id.clone())
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;
    }

    tx.commit().await.map_err(|e| e.to_string())?;
    Ok(())
}

// ---- Buat Purchase Order (pesanan) atomik: header + baris ----

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PurchaseOrderIn {
    id: String,
    number: String,
    supplier_id: Option<String>,
    at: String,
    total: i64,
    note: Option<String>,
    user_id: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PurchaseOrderItemIn {
    id: String,
    po_id: String,
    product_id: String,
    variant_id: String,
    name: String,
    qty: i64,
    unit_name: String,
    unit_factor: i64,
    unit_cost: i64,
    line_total: i64,
}

#[derive(Deserialize)]
pub struct CreatePurchaseOrderPayload {
    order: PurchaseOrderIn,
    items: Vec<PurchaseOrderItemIn>,
}

#[tauri::command]
pub async fn create_purchase_order_tx(
    db_instances: tauri::State<'_, DbInstances>,
    payload: CreatePurchaseOrderPayload,
) -> Result<(), String> {
    let instances = db_instances.0.read().await;
    let pool = match instances.get(DB_KEY) {
        Some(DbPool::Sqlite(pool)) => pool,
        _ => return Err("Database SQLite belum dimuat".into()),
    };

    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;

    let o = &payload.order;
    sqlx::query(
        "INSERT INTO PurchaseOrder (id, number, supplierId, at, status, total, note, userId) \
         VALUES (?, ?, ?, ?, 'OPEN', ?, ?, ?)",
    )
    .bind(o.id.clone())
    .bind(o.number.clone())
    .bind(o.supplier_id.clone())
    .bind(o.at.clone())
    .bind(o.total)
    .bind(o.note.clone())
    .bind(o.user_id.clone())
    .execute(&mut *tx)
    .await
    .map_err(|e| e.to_string())?;

    for it in &payload.items {
        sqlx::query(
            "INSERT INTO PurchaseOrderItem (id, poId, productId, variantId, name, qty, unitName, unitFactor, unitCost, lineTotal) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(it.id.clone())
        .bind(it.po_id.clone())
        .bind(it.product_id.clone())
        .bind(it.variant_id.clone())
        .bind(it.name.clone())
        .bind(it.qty)
        .bind(it.unit_name.clone())
        .bind(it.unit_factor)
        .bind(it.unit_cost)
        .bind(it.line_total)
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;
    }

    tx.commit().await.map_err(|e| e.to_string())?;
    Ok(())
}

// ---- Retur pembelian atomik: PurchaseReturn + items + movements(RETURN) + update HPP ----

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReturnIn {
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
pub struct ReturnItemIn {
    id: String,
    return_id: String,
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
pub struct CreatePurchaseReturnPayload {
    #[serde(rename = "return")]
    ret: ReturnIn,
    items: Vec<ReturnItemIn>,
    movements: Vec<MovementIn>,
    variant_costs: Vec<VariantCostIn>,
}

#[tauri::command]
pub async fn create_purchase_return_tx(
    db_instances: tauri::State<'_, DbInstances>,
    payload: CreatePurchaseReturnPayload,
) -> Result<(), String> {
    let instances = db_instances.0.read().await;
    let pool = match instances.get(DB_KEY) {
        Some(DbPool::Sqlite(pool)) => pool,
        _ => return Err("Database SQLite belum dimuat".into()),
    };

    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;

    let r = &payload.ret;
    sqlx::query(
        "INSERT INTO PurchaseReturn (id, number, supplierId, warehouseId, at, status, total, note, userId) \
         VALUES (?, ?, ?, ?, ?, 'COMPLETED', ?, ?, ?)",
    )
    .bind(r.id.clone())
    .bind(r.number.clone())
    .bind(r.supplier_id.clone())
    .bind(r.warehouse_id.clone())
    .bind(r.at.clone())
    .bind(r.total)
    .bind(r.note.clone())
    .bind(r.user_id.clone())
    .execute(&mut *tx)
    .await
    .map_err(|e| e.to_string())?;

    for it in &payload.items {
        sqlx::query(
            "INSERT INTO PurchaseReturnItem (id, returnId, productId, variantId, name, qty, unitName, unitFactor, unitCost, lineTotal, avgCostAfter) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(it.id.clone())
        .bind(it.return_id.clone())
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
