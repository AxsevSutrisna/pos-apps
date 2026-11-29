mod printer;
mod purchase;
mod sale;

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
    ];

    tauri::Builder::default()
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
            purchase::create_purchase_tx
        ])
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}
