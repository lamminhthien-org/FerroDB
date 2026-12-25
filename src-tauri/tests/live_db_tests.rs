use ferrodb_lib::db::{create_adapter, DatabaseAdapter};
use ferrodb_lib::drivers;
use ferrodb_lib::models::{CellEdit, ConnectionConfig, DbEngine, DriverStatus};
use serde_json::json;
use std::collections::HashMap;
use std::path::PathBuf;

fn sqlite_config() -> ConnectionConfig {
    let db_path: PathBuf = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../docker/seed/test_chinook.db");
    ConnectionConfig {
        id: "test-sqlite".to_string(),
        name: "Test SQLite Chinook".to_string(),
        folder: "Test".to_string(),
        engine: DbEngine::Sqlite,
        driver_id: "sqlite".to_string(),
        host: None,
        port: None,
        database: db_path.to_string_lossy().to_string(),
        username: None,
        password: None,
        save_password: false,
        has_password: false,
        ssl_mode: None,
        read_only: Some(false),
        advanced: None,
        driver_properties: None,
    }
}

fn postgres_config() -> ConnectionConfig {
    ConnectionConfig {
        id: "test-postgres".to_string(),
        name: "Test PostgreSQL 17".to_string(),
        folder: "Test".to_string(),
        engine: DbEngine::Postgres,
        driver_id: "postgresql".to_string(),
        host: Some("127.0.0.1".to_string()),
        port: Some(5439),
        database: "ferrodb_test".to_string(),
        username: Some("testuser".to_string()),
        password: Some("testpass".to_string()),
        save_password: true,
        has_password: true,
        ssl_mode: Some("disable".to_string()),
        read_only: Some(false),
        advanced: None,
        driver_properties: None,
    }
}

fn mysql_config() -> ConnectionConfig {
    ConnectionConfig {
        id: "test-mysql".to_string(),
        name: "Test MySQL 8.4".to_string(),
        folder: "Test".to_string(),
        engine: DbEngine::Mysql,
        driver_id: "mysql".to_string(),
        host: Some("127.0.0.1".to_string()),
        port: Some(3309),
        database: "ferrodb_test".to_string(),
        username: Some("testuser".to_string()),
        password: Some("testpass".to_string()),
        save_password: true,
        has_password: true,
        ssl_mode: None,
        read_only: Some(false),
        advanced: None,
        driver_properties: None,
    }
}

#[tokio::test]
async fn test_live_sqlite_adapter() {
    let cfg = sqlite_config();
    let adapter = create_adapter(&cfg)
        .await
        .expect("Failed to connect to SQLite test_chinook.db");

    assert_eq!(adapter.engine(), DbEngine::Sqlite);

    // 1. get_schema_metadata
    let schema = adapter
        .get_schema_metadata(&cfg.id)
        .await
        .expect("SQLite get_schema_metadata failed");
    assert!(schema.tables.contains(&"artists".to_string()));
    assert!(schema.tables.contains(&"albums".to_string()));
    assert!(schema.tables.contains(&"tracks".to_string()));
    assert!(schema.tables.contains(&"employees".to_string()));
    assert!(schema.tables.contains(&"customers".to_string()));
    assert!(schema.tables.contains(&"invoices".to_string()));
    assert!(schema.tables.contains(&"invoice_items".to_string()));
    assert!(schema.views.contains(&"v_track_details".to_string()));
    assert!(!schema.indexes.is_empty(), "Expected SQLite indexes");
    assert!(
        schema.triggers.iter().any(|t| t.name == "trg_invoices_audit"),
        "Expected trg_invoices_audit trigger"
    );
    assert!(!schema.data_types.is_empty(), "Expected SQLite data types");

    // 2. get_table_metadata (employees with self-FK, invoices with trigger & references)
    let emp_meta = adapter
        .get_table_metadata("employees")
        .await
        .expect("SQLite get_table_metadata(employees) failed");
    assert!(!emp_meta.columns.is_empty());
    assert!(!emp_meta.keys.is_empty(), "Expected PK on employees");
    assert!(
        emp_meta
            .foreign_keys
            .iter()
            .any(|fk| fk.referenced_table == "employees"),
        "Expected self-referencing FK on employees"
    );
    assert!(
        !emp_meta.references.is_empty(),
        "Expected incoming references to employees"
    );
    assert!(emp_meta.ddl.to_uppercase().contains("CREATE TABLE"));

    let inv_meta = adapter
        .get_table_metadata("invoices")
        .await
        .expect("SQLite get_table_metadata(invoices) failed");
    assert!(
        inv_meta.triggers.iter().any(|t| t.name == "trg_invoices_audit"),
        "Expected trigger on invoices"
    );
    assert!(
        inv_meta.indexes.iter().any(|i| i.name == "idx_invoices_customer"),
        "Expected index on invoices"
    );

    // 3. query_table_data (with WHERE, ORDER BY, limit, offset)
    let data = adapter
        .query_table_data("tracks", Some("UnitPrice >= 0.99"), Some("TrackId ASC"), 2, 1)
        .await
        .expect("SQLite query_table_data failed");
    assert_eq!(data.rows.len(), 2);
    assert!(data.columns.iter().any(|c| c.name == "Name"));

    // 4. get_distinct_values
    let distinct = adapter
        .get_distinct_values("tracks", "Genre")
        .await
        .expect("SQLite get_distinct_values failed");
    assert!(distinct.len() >= 3);
    assert!(distinct.iter().any(|d| d.value.as_deref() == Some("Rock")));

    // 5. execute_sql (SELECT)
    let sql_res = adapter
        .execute_sql("SELECT ArtistId, Name FROM artists ORDER BY ArtistId ASC")
        .await
        .expect("SQLite execute_sql failed");
    assert!(sql_res.row_count >= 4);

    // 6. apply_table_edits (INSERT, UPDATE, DELETE)
    let mut insert_row = HashMap::new();
    insert_row.insert("ArtistId".to_string(), json!(999));
    insert_row.insert("Name".to_string(), json!("Test Insert Artist"));
    let stmts = adapter
        .apply_table_edits("artists", &[], &[insert_row], &[])
        .await
        .expect("SQLite INSERT via apply_table_edits failed");
    assert_eq!(stmts.len(), 1);

    let mut pk = HashMap::new();
    pk.insert("ArtistId".to_string(), json!(999));
    let edit = CellEdit {
        row_primary_key: pk.clone(),
        column: "Name".to_string(),
        new_value: json!("Test Updated Artist"),
    };
    let stmts = adapter
        .apply_table_edits("artists", &[edit], &[], &[])
        .await
        .expect("SQLite UPDATE via apply_table_edits failed");
    assert_eq!(stmts.len(), 1);

    let check = adapter
        .query_table_data("artists", Some("ArtistId = 999"), None, 10, 0)
        .await
        .expect("SQLite verify update failed");
    assert_eq!(check.rows.len(), 1);
    assert_eq!(check.rows[0][1], json!("Test Updated Artist"));

    let stmts = adapter
        .apply_table_edits("artists", &[], &[], &[pk])
        .await
        .expect("SQLite DELETE via apply_table_edits failed");
    assert_eq!(stmts.len(), 1);

    let check_del = adapter
        .query_table_data("artists", Some("ArtistId = 999"), None, 10, 0)
        .await
        .expect("SQLite verify delete failed");
    assert_eq!(check_del.rows.len(), 0);

    // 7. search_database (metadata + fulltext)
    let meta_hits = adapter
        .search(&cfg.id, &cfg.name, "track", "metadata", 50, false)
        .await
        .expect("SQLite metadata search failed");
    assert!(!meta_hits.is_empty(), "Expected metadata search hits for 'track'");

    let fulltext_hits = adapter
        .search(&cfg.id, &cfg.name, "Radiohead", "fulltext", 50, false)
        .await
        .expect("SQLite fulltext search failed");
    assert!(
        !fulltext_hits.is_empty(),
        "Expected fulltext search hits for 'Radiohead'"
    );

    adapter.close().await;
    println!("SQLite live adapter tests PASSED!");
}

#[tokio::test]
async fn test_live_postgres_adapter() {
    let cfg = postgres_config();
    let adapter: std::sync::Arc<dyn DatabaseAdapter> = create_adapter(&cfg)
        .await
        .expect("Failed to connect to PostgreSQL on localhost:5439");

    assert_eq!(adapter.engine(), DbEngine::Postgres);

    // 1. get_schema_metadata
    let schema = adapter
        .get_schema_metadata(&cfg.id)
        .await
        .expect("Postgres get_schema_metadata failed");
    assert!(schema.tables.contains(&"departments".to_string()));
    assert!(schema.tables.contains(&"employees".to_string()));
    assert!(schema.tables.contains(&"customers".to_string()));
    assert!(schema.tables.contains(&"products".to_string()));
    assert!(schema.tables.contains(&"orders".to_string()));
    assert!(schema.tables.contains(&"order_items".to_string()));
    assert!(schema.tables.contains(&"audit_log".to_string()));
    assert!(schema.views.contains(&"v_employee_sales".to_string()));
    assert!(!schema.indexes.is_empty(), "Expected Postgres indexes");
    assert!(
        schema.sequences.iter().any(|s| s.name == "invoice_num_seq"),
        "Expected invoice_num_seq sequence"
    );
    assert!(
        schema.triggers.iter().any(|t| t.name == "trg_orders_audit"),
        "Expected trg_orders_audit trigger"
    );
    assert!(!schema.data_types.is_empty(), "Expected Postgres data types");
    assert!(
        schema.extensions.iter().any(|e| e.name == "uuid-ossp" && e.installed),
        "Expected uuid-ossp installed"
    );
    assert!(
        schema.extensions.iter().any(|e| e.name == "pg_trgm" && e.installed),
        "Expected pg_trgm installed"
    );

    // 2. get_table_metadata (employees self-FK, order_items composite PK + multi-FKs, orders trigger)
    let emp_meta = adapter
        .get_table_metadata("employees")
        .await
        .expect("Postgres get_table_metadata(employees) failed");
    assert!(!emp_meta.columns.is_empty());
    assert!(!emp_meta.keys.is_empty());
    assert!(
        emp_meta
            .foreign_keys
            .iter()
            .any(|fk| fk.referenced_table == "employees"),
        "Expected self-referencing FK on employees"
    );
    assert!(!emp_meta.references.is_empty());
    assert!(emp_meta.ddl.to_uppercase().contains("CREATE TABLE"));

    let oi_meta = adapter
        .get_table_metadata("order_items")
        .await
        .expect("Postgres get_table_metadata(order_items) failed");
    assert!(oi_meta.foreign_keys.len() >= 2, "Expected multi-FKs on order_items");

    let ord_meta = adapter
        .get_table_metadata("orders")
        .await
        .expect("Postgres get_table_metadata(orders) failed");
    assert!(
        ord_meta.triggers.iter().any(|t| t.name == "trg_orders_audit"),
        "Expected trigger on orders"
    );

    // 3. query_table_data (with WHERE, ORDER BY, limit, offset)
    let data = adapter
        .query_table_data("products", Some("unit_price >= 350"), Some("product_id ASC"), 2, 1)
        .await
        .expect("Postgres query_table_data failed");
    assert_eq!(data.rows.len(), 2);

    // 4. get_distinct_values
    let distinct = adapter
        .get_distinct_values("products", "category")
        .await
        .expect("Postgres get_distinct_values failed");
    assert!(distinct.len() >= 3);
    assert!(distinct.iter().any(|d| d.value.as_deref() == Some("Software")));

    // 5. execute_sql (SELECT)
    let sql_res = adapter
        .execute_sql("SELECT department_id, name FROM departments ORDER BY department_id ASC")
        .await
        .expect("Postgres execute_sql failed");
    assert!(sql_res.row_count >= 3);

    // 6. apply_table_edits (INSERT, UPDATE, DELETE)
    let mut insert_row = HashMap::new();
    insert_row.insert("department_id".to_string(), json!(999));
    insert_row.insert("name".to_string(), json!("QA Lab"));
    insert_row.insert("location".to_string(), json!("Seattle"));
    let stmts = adapter
        .apply_table_edits("departments", &[], &[insert_row], &[])
        .await
        .expect("Postgres INSERT via apply_table_edits failed");
    assert_eq!(stmts.len(), 1);

    let mut pk = HashMap::new();
    pk.insert("department_id".to_string(), json!(999));
    let edit = CellEdit {
        row_primary_key: pk.clone(),
        column: "location".to_string(),
        new_value: json!("Boston"),
    };
    let stmts = adapter
        .apply_table_edits("departments", &[edit], &[], &[])
        .await
        .expect("Postgres UPDATE via apply_table_edits failed");
    assert_eq!(stmts.len(), 1);

    let check = adapter
        .query_table_data("departments", Some("department_id = 999"), None, 10, 0)
        .await
        .expect("Postgres verify update failed");
    assert_eq!(check.rows.len(), 1);
    assert_eq!(check.rows[0][2], json!("Boston"));

    let stmts = adapter
        .apply_table_edits("departments", &[], &[], &[pk])
        .await
        .expect("Postgres DELETE via apply_table_edits failed");
    assert_eq!(stmts.len(), 1);

    let check_del = adapter
        .query_table_data("departments", Some("department_id = 999"), None, 10, 0)
        .await
        .expect("Postgres verify delete failed");
    assert_eq!(check_del.rows.len(), 0);

    // 7. search_database (metadata + fulltext)
    let meta_hits = adapter
        .search(&cfg.id, &cfg.name, "employee", "metadata", 50, false)
        .await
        .expect("Postgres metadata search failed");
    assert!(!meta_hits.is_empty(), "Expected Postgres metadata search hits");

    let fulltext_hits = adapter
        .search(&cfg.id, &cfg.name, "Nordic Labs", "fulltext", 50, false)
        .await
        .expect("Postgres fulltext search failed");
    assert!(!fulltext_hits.is_empty(), "Expected Postgres fulltext search hits");

    // 8. PostgreSQL Extensions: list, install("pgcrypto"), update("pgcrypto"), drop("pgcrypto")
    let exts = adapter
        .list_extensions()
        .await
        .expect("Postgres list_extensions failed");
    assert!(exts.iter().any(|e| e.name == "pgcrypto"));

    let install_msg = adapter
        .install_extension("pgcrypto", Some("public"))
        .await
        .expect("Postgres install_extension(pgcrypto) failed");
    assert!(!install_msg.is_empty());

    let exts_after_install = adapter
        .list_extensions()
        .await
        .expect("Postgres list_extensions after install failed");
    assert!(
        exts_after_install
            .iter()
            .any(|e| e.name == "pgcrypto" && e.installed),
        "Expected pgcrypto to be installed"
    );

    let update_msg = adapter
        .update_extension("pgcrypto")
        .await
        .expect("Postgres update_extension(pgcrypto) failed");
    assert!(!update_msg.is_empty());

    let drop_msg = adapter
        .drop_extension("pgcrypto")
        .await
        .expect("Postgres drop_extension(pgcrypto) failed");
    assert!(!drop_msg.is_empty());

    let exts_after_drop = adapter
        .list_extensions()
        .await
        .expect("Postgres list_extensions after drop failed");
    assert!(
        exts_after_drop
            .iter()
            .any(|e| e.name == "pgcrypto" && !e.installed),
        "Expected pgcrypto to be uninstalled after drop"
    );

    adapter.close().await;
    println!("PostgreSQL live adapter tests PASSED!");
}

#[tokio::test]
async fn test_live_mysql_adapter() {
    let cfg = mysql_config();
    let adapter = create_adapter(&cfg)
        .await
        .expect("Failed to connect to MySQL on localhost:3309");

    assert_eq!(adapter.engine(), DbEngine::Mysql);

    // 1. get_schema_metadata
    let schema = adapter
        .get_schema_metadata(&cfg.id)
        .await
        .expect("MySQL get_schema_metadata failed");
    assert!(schema.tables.contains(&"departments".to_string()));
    assert!(schema.tables.contains(&"employees".to_string()));
    assert!(schema.tables.contains(&"customers".to_string()));
    assert!(schema.tables.contains(&"products".to_string()));
    assert!(schema.tables.contains(&"orders".to_string()));
    assert!(schema.tables.contains(&"order_items".to_string()));
    assert!(schema.tables.contains(&"audit_log".to_string()));
    assert!(schema.views.contains(&"v_employee_sales".to_string()));
    assert!(!schema.indexes.is_empty(), "Expected MySQL indexes");
    assert!(
        schema.triggers.iter().any(|t| t.name == "trg_orders_audit"),
        "Expected trg_orders_audit trigger"
    );
    assert!(!schema.data_types.is_empty(), "Expected MySQL data types");
    assert!(!schema.extensions.is_empty(), "Expected MySQL plugins in extensions");

    // 2. get_table_metadata
    let emp_meta = adapter
        .get_table_metadata("employees")
        .await
        .expect("MySQL get_table_metadata(employees) failed");
    assert!(!emp_meta.columns.is_empty());
    assert!(!emp_meta.keys.is_empty());
    assert!(
        emp_meta
            .foreign_keys
            .iter()
            .any(|fk| fk.referenced_table == "employees"),
        "Expected self-referencing FK on employees"
    );
    assert!(!emp_meta.references.is_empty());
    assert!(emp_meta.ddl.to_uppercase().contains("CREATE TABLE"));

    let ord_meta = adapter
        .get_table_metadata("orders")
        .await
        .expect("MySQL get_table_metadata(orders) failed");
    assert!(
        ord_meta.triggers.iter().any(|t| t.name == "trg_orders_audit"),
        "Expected trigger on orders"
    );

    // 3. query_table_data (with WHERE, ORDER BY, limit, offset)
    let data = adapter
        .query_table_data("products", Some("unit_price >= 350"), Some("product_id ASC"), 2, 1)
        .await
        .expect("MySQL query_table_data failed");
    assert_eq!(data.rows.len(), 2);

    // 4. get_distinct_values
    let distinct = adapter
        .get_distinct_values("products", "category")
        .await
        .expect("MySQL get_distinct_values failed");
    assert!(distinct.len() >= 3);
    assert!(distinct.iter().any(|d| d.value.as_deref() == Some("Software")));

    // 5. execute_sql (SELECT)
    let sql_res = adapter
        .execute_sql("SELECT department_id, name FROM departments ORDER BY department_id ASC")
        .await
        .expect("MySQL execute_sql failed");
    assert!(sql_res.row_count >= 3);

    // 6. apply_table_edits (INSERT, UPDATE, DELETE)
    let mut insert_row = HashMap::new();
    insert_row.insert("department_id".to_string(), json!(999));
    insert_row.insert("name".to_string(), json!("QA Lab"));
    insert_row.insert("location".to_string(), json!("Seattle"));
    let stmts = adapter
        .apply_table_edits("departments", &[], &[insert_row], &[])
        .await
        .expect("MySQL INSERT via apply_table_edits failed");
    assert_eq!(stmts.len(), 1);

    let mut pk = HashMap::new();
    pk.insert("department_id".to_string(), json!(999));
    let edit = CellEdit {
        row_primary_key: pk.clone(),
        column: "location".to_string(),
        new_value: json!("Boston"),
    };
    let stmts = adapter
        .apply_table_edits("departments", &[edit], &[], &[])
        .await
        .expect("MySQL UPDATE via apply_table_edits failed");
    assert_eq!(stmts.len(), 1);

    let check = adapter
        .query_table_data("departments", Some("department_id = 999"), None, 10, 0)
        .await
        .expect("MySQL verify update failed");
    assert_eq!(check.rows.len(), 1);
    assert_eq!(check.rows[0][2], json!("Boston"));

    let stmts = adapter
        .apply_table_edits("departments", &[], &[], &[pk])
        .await
        .expect("MySQL DELETE via apply_table_edits failed");
    assert_eq!(stmts.len(), 1);

    let check_del = adapter
        .query_table_data("departments", Some("department_id = 999"), None, 10, 0)
        .await
        .expect("MySQL verify delete failed");
    assert_eq!(check_del.rows.len(), 0);

    // 7. search_database (metadata + fulltext)
    let meta_hits = adapter
        .search(&cfg.id, &cfg.name, "employee", "metadata", 50, false)
        .await
        .expect("MySQL metadata search failed");
    assert!(!meta_hits.is_empty(), "Expected MySQL metadata search hits");

    let fulltext_hits = adapter
        .search(&cfg.id, &cfg.name, "Sakura Systems", "fulltext", 50, false)
        .await
        .expect("MySQL fulltext search failed");
    assert!(!fulltext_hits.is_empty(), "Expected MySQL fulltext search hits");

    // 8. MySQL Extensions (INFORMATION_SCHEMA.PLUGINS)
    let plugins = adapter
        .list_extensions()
        .await
        .expect("MySQL list_extensions failed");
    assert!(!plugins.is_empty(), "Expected active plugins from INFORMATION_SCHEMA.PLUGINS");
    assert!(
        plugins.iter().any(|p| p.installed && p.status.as_deref() == Some("ACTIVE")),
        "Expected at least one ACTIVE plugin"
    );

    adapter.close().await;
    println!("MySQL live adapter tests PASSED!");
}

#[tokio::test]
async fn test_driver_manager() {
    let list = drivers::list_drivers().expect("list_drivers failed");
    assert!(list.len() >= 4, "Expected at least 4 drivers in catalog");
    assert!(list.iter().any(|d| d.id == "postgresql"));
    assert!(list.iter().any(|d| d.id == "mysql"));
    assert!(list.iter().any(|d| d.id == "sqlite"));

    let checked = drivers::check_driver_updates().expect("check_driver_updates failed");
    assert_eq!(checked.len(), list.len());

    let updated = drivers::download_or_update_driver("redshift")
        .await
        .expect("download_or_update_driver(redshift) failed");
    assert_eq!(updated.id, "redshift");
    assert_eq!(updated.status, DriverStatus::Installed);
    assert_eq!(
        updated.installed_version.as_deref(),
        Some(updated.latest_version.as_str())
    );
    assert!(updated.local_path.is_some());
    println!("Driver manager tests PASSED!");
}
