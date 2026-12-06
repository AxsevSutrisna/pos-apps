mod backup;
mod consignment;
mod export;
mod opname;
mod printer;
mod purchase;
mod sale;
mod transfer;

use tauri_plugin_sql::{Migration, MigrationKind};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Migrasi skema database (dijalankan otomatis saat plugin SQLite dimuat).
    let migrations = vec![
        Migration {
            version: 1,
            description: "create_initial_schema",
            sql: include_str!("../migrations/0001_init.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 2,
            description: "rbac_roles_permissions",
            sql: include_str!("../migrations/0002_rbac.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 3,
            description: "saleitem_cost_snapshot",
            sql: include_str!("../migrations/0003_saleitem_cost.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 4,
            description: "variant_warehouse_foundation",
            sql: include_str!("../migrations/0004_variant_warehouse.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 5,
            description: "barcode_variant",
            sql: include_str!("../migrations/0005_barcode_variant.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 6,
            description: "product_units",
            sql: include_str!("../migrations/0006_product_units.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 7,
            description: "purchasing",
            sql: include_str!("../migrations/0007_purchasing.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 8,
            description: "price_lists",
            sql: include_str!("../migrations/0008_price_lists.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 9,
            description: "purchase_orders",
            sql: include_str!("../migrations/0009_purchase_orders.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 10,
            description: "stock_opname",
            sql: include_str!("../migrations/0010_stock_opname.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 11,
            description: "purchase_returns",
            sql: include_str!("../migrations/0011_purchase_returns.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 12,
            description: "stock_transfer",
            sql: include_str!("../migrations/0012_stock_transfer.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 13,
            description: "variant_minstock_archive",
            sql: include_str!("../migrations/0013_variant_minstock_archive.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 14,
            description: "movement_reason",
            sql: include_str!("../migrations/0014_movement_reason.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 15,
            description: "sale_hold_return",
            sql: include_str!("../migrations/0015_sale_hold_return.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 16,
            description: "cash_session",
            sql: include_str!("../migrations/0016_cash_session.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 17,
            description: "customer_credit_expense",
            sql: include_str!("../migrations/0017_customer_credit_expense.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 18,
            description: "price_qtybreak",
            sql: include_str!("../migrations/0018_price_qtybreak.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 19,
            description: "stock_batch",
            sql: include_str!("../migrations/0019_stock_batch.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 20,
            description: "supplier_payable",
            sql: include_str!("../migrations/0020_supplier_payable.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 21,
            description: "audit_log",
            sql: include_str!("../migrations/0021_audit_log.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 22,
            description: "promo",
            sql: include_str!("../migrations/0022_promo.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 23,
            description: "promo_bxgy",
            sql: include_str!("../migrations/0023_promo_bxgy.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 24,
            description: "consignment",
            sql: include_str!("../migrations/0024_consignment.sql"),
            kind: MigrationKind::Up,
        },
    ];

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations("sqlite:pos.db", migrations)
                .build(),
        )
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            printer::print_receipt,
            sale::create_sale_tx,
            sale::void_sale_tx,
            purchase::create_purchase_tx,
            purchase::create_purchase_order_tx,
            purchase::create_purchase_return_tx,
            opname::post_opname_tx,
            transfer::create_transfer_tx,
            consignment::create_consignment_tx,
            consignment::settle_consignment_tx,
            export::write_text_file,
            backup::backup_database,
            backup::restore_database
        ])
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}
