use ferrolensdb_lib::db::mysql::MysqlAdapter;
use ferrolensdb_lib::db::{create_adapter, DatabaseAdapter};
use ferrolensdb_lib::models::{AdvancedConfig, CellEdit, ConnectionConfig, DbEngine};
use serde_json::json;
use std::collections::HashMap;

fn mysql_config(id: &str, show_all_databases: bool) -> ConnectionConfig {
    ConnectionConfig {
        id: id.to_string(),
        name: "E2E MySQL 8.4".to_string(),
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
        advanced: Some(AdvancedConfig {
            show_all_databases: Some(show_all_databases),
            ..Default::default()
        }),
        driver_properties: None,
    }
}

/// 1. Connection & ping (`MysqlAdapter::connect`, `create_adapter`, error handling).
#[tokio::test]
async fn e2e_mysql_connection_and_ping() {
    let cfg = mysql_config("e2e-mysql-ping", false);
    let adapter = create_adapter(&cfg)
        .await
        .expect("Failed to connect to MySQL on 127.0.0.1:3309");

    assert_eq!(adapter.engine(), DbEngine::Mysql);

    let ping = adapter
        .execute_sql("SELECT 1 AS ok, DATABASE() AS current_db")
        .await
        .expect("MySQL ping query should succeed");
    assert_eq!(ping.row_count, 1);
    assert_eq!(ping.rows[0][0].as_i64(), Some(1));
    assert_eq!(ping.rows[0][1].as_str(), Some("ferrodb_test"));

    adapter.close().await;

    // Invalid credentials should return an error
    let mut bad_cfg = mysql_config("e2e-mysql-bad-pass", false);
    bad_cfg.password = Some("definitely_wrong_password".to_string());
    let err = MysqlAdapter::connect(&bad_cfg).await;
    assert!(err.is_err(), "Expected connection with bad password to fail");
}

/// 2. Schema & database listing (`get_schema_metadata`, `show_all_databases`).
#[tokio::test]
async fn e2e_mysql_schema_and_database_listing() {
    // Single-database mode (show_all_databases = false)
    let cfg_single = mysql_config("e2e-mysql-single-db", false);
    let adapter_single = MysqlAdapter::connect(&cfg_single)
        .await
        .expect("Failed to connect to MySQL");

    let meta_single = adapter_single
        .get_schema_metadata(&cfg_single.id)
        .await
        .expect("get_schema_metadata failed");
    assert_eq!(meta_single.engine, DbEngine::Mysql);
    assert_eq!(meta_single.database_name, "ferrodb_test");
    assert_eq!(meta_single.databases, vec!["ferrodb_test".to_string()]);
    assert!(meta_single.tables.contains(&"departments".to_string()));
    assert!(meta_single.tables.contains(&"employees".to_string()));
    assert!(meta_single.views.contains(&"v_employee_sales".to_string()));
    assert!(!meta_single.indexes.is_empty());
    assert!(!meta_single.triggers.is_empty());
    assert!(!meta_single.data_types.is_empty());
    assert!(!meta_single.extensions.is_empty());
    adapter_single.close().await;

    // Multi-database mode (show_all_databases = true)
    let cfg_all = mysql_config("e2e-mysql-all-dbs", true);
    let adapter_all = MysqlAdapter::connect(&cfg_all)
        .await
        .expect("Failed to connect to MySQL");

    let meta_all = adapter_all
        .get_schema_metadata(&cfg_all.id)
        .await
        .expect("get_schema_metadata(show_all_databases=true) failed");
    assert!(
        meta_all.databases.len() >= 2,
        "Expected multiple databases when show_all_databases=true, got {:?}",
        meta_all.databases
    );
    assert_eq!(
        meta_all.databases.first().map(String::as_str),
        Some("ferrodb_test"),
        "Current database should be listed first"
    );
    assert!(
        meta_all.databases.contains(&"information_schema".to_string()),
        "Expected information_schema in databases list"
    );
    adapter_all.close().await;
}

fn mysql_root_config(id: &str) -> ConnectionConfig {
    let mut cfg = mysql_config(id, false);
    cfg.username = Some("root".to_string());
    cfg.password = Some("rootpass".to_string());
    cfg
}

/// 3. Table metadata: columns, primary keys, foreign keys, incoming references, indexes, triggers, DDL.
#[tokio::test]
async fn e2e_mysql_table_metadata_columns_keys_fks_indexes_ddl() {
    let cfg = mysql_root_config("e2e-mysql-meta");
    let adapter = MysqlAdapter::connect(&cfg)
        .await
        .expect("Failed to connect to MySQL as root");

    // Clean up any leftovers from previous interrupted runs
    let _ = adapter
        .execute_sql("DROP TRIGGER IF EXISTS e2e_mysql_child_trg")
        .await;
    let _ = adapter
        .execute_sql("DROP TABLE IF EXISTS e2e_mysql_meta_child")
        .await;
    let _ = adapter
        .execute_sql("DROP TABLE IF EXISTS e2e_mysql_meta_parent")
        .await;

    // Create parent & child tables with PK, FK, unique index, composite index, comments, defaults
    adapter
        .execute_sql(
            "CREATE TABLE e2e_mysql_meta_parent (
                parent_id INT AUTO_INCREMENT PRIMARY KEY,
                code VARCHAR(32) NOT NULL COMMENT 'Unique parent code',
                UNIQUE KEY uq_e2e_parent_code (code)
            )",
        )
        .await
        .expect("CREATE TABLE e2e_mysql_meta_parent failed");

    adapter
        .execute_sql(
            "CREATE TABLE e2e_mysql_meta_child (
                child_id INT AUTO_INCREMENT PRIMARY KEY,
                parent_id INT NOT NULL,
                title VARCHAR(64) NOT NULL DEFAULT 'untitled',
                amount DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
                is_active BOOLEAN NOT NULL DEFAULT TRUE,
                payload JSON NULL,
                created_on DATE NULL,
                CONSTRAINT fk_e2e_child_parent FOREIGN KEY (parent_id) REFERENCES e2e_mysql_meta_parent(parent_id),
                INDEX idx_e2e_child_parent_title (parent_id, title)
            )",
        )
        .await
        .expect("CREATE TABLE e2e_mysql_meta_child failed");

    adapter
        .execute_sql(
            "CREATE TRIGGER e2e_mysql_child_trg
             BEFORE INSERT ON e2e_mysql_meta_child
             FOR EACH ROW
             SET NEW.title = TRIM(NEW.title)",
        )
        .await
        .expect("CREATE TRIGGER e2e_mysql_child_trg failed");

    // Inspect parent metadata
    let parent_meta = adapter
        .get_table_metadata("e2e_mysql_meta_parent")
        .await
        .expect("get_table_metadata(parent) failed");
    assert_eq!(parent_meta.name, "e2e_mysql_meta_parent");
    assert_eq!(parent_meta.columns.len(), 2);

    let pid_col = parent_meta
        .columns
        .iter()
        .find(|c| c.name == "parent_id")
        .expect("parent_id column missing");
    assert!(pid_col.is_primary_key);
    assert!(pid_col.auto_increment);
    assert!(pid_col.not_null);

    let code_col = parent_meta
        .columns
        .iter()
        .find(|c| c.name == "code")
        .expect("code column missing");
    assert_eq!(code_col.length, Some(32));
    assert_eq!(code_col.description.as_deref(), Some("Unique parent code"));

    assert!(
        parent_meta
            .keys
            .iter()
            .any(|k| k.key_type == "PRIMARY" && k.columns == vec!["parent_id"]),
        "Expected PRIMARY key on parent_id"
    );
    assert!(
        parent_meta
            .indexes
            .iter()
            .any(|i| i.name == "uq_e2e_parent_code" && i.unique && i.columns == vec!["code"]),
        "Expected unique index uq_e2e_parent_code"
    );
    assert!(
        parent_meta
            .references
            .iter()
            .any(|r| r.referenced_table == "e2e_mysql_meta_child"
                && r.columns == vec!["parent_id"]),
        "Expected incoming reference from e2e_mysql_meta_child"
    );
    assert!(parent_meta.ddl.to_uppercase().contains("CREATE TABLE"));

    // Inspect child metadata
    let child_meta = adapter
        .get_table_metadata("e2e_mysql_meta_child")
        .await
        .expect("get_table_metadata(child) failed");
    assert_eq!(child_meta.columns.len(), 7);

    let fk_col = child_meta
        .columns
        .iter()
        .find(|c| c.name == "parent_id")
        .expect("parent_id column missing on child");
    assert!(fk_col.is_foreign_key);

    let title_col = child_meta
        .columns
        .iter()
        .find(|c| c.name == "title")
        .expect("title column missing");
    assert_eq!(title_col.default_value.as_deref(), Some("untitled"));
    assert_eq!(title_col.length, Some(64));

    assert!(
        child_meta.foreign_keys.iter().any(|fk| {
            fk.name == "fk_e2e_child_parent"
                && fk.referenced_table == "e2e_mysql_meta_parent"
                && fk.columns == vec!["parent_id"]
                && fk.referenced_columns == vec!["parent_id"]
        }),
        "Expected FK fk_e2e_child_parent"
    );
    assert!(
        child_meta.indexes.iter().any(|i| {
            i.name == "idx_e2e_child_parent_title"
                && !i.unique
                && i.columns == vec!["parent_id", "title"]
        }),
        "Expected composite index idx_e2e_child_parent_title"
    );
    assert!(
        child_meta
            .triggers
            .iter()
            .any(|t| t.name == "e2e_mysql_child_trg"),
        "Expected trigger e2e_mysql_child_trg"
    );
    assert!(child_meta.ddl.contains("fk_e2e_child_parent"));

    // Cleanup
    let _ = adapter
        .execute_sql("DROP TRIGGER IF EXISTS e2e_mysql_child_trg")
        .await;
    let _ = adapter
        .execute_sql("DROP TABLE IF EXISTS e2e_mysql_meta_child")
        .await;
    let _ = adapter
        .execute_sql("DROP TABLE IF EXISTS e2e_mysql_meta_parent")
        .await;
    adapter.close().await;
}

/// 4. Query execution: SELECT, DDL, DML, SHOW/DESCRIBE, data types, and error handling.
#[tokio::test]
async fn e2e_mysql_query_execution_select_ddl_dml_and_errors() {
    let cfg = mysql_config("e2e-mysql-query", false);
    let adapter = MysqlAdapter::connect(&cfg)
        .await
        .expect("Failed to connect to MySQL");

    let _ = adapter
        .execute_sql("DROP TABLE IF EXISTS e2e_mysql_query_test")
        .await;

    // DDL: CREATE TABLE
    let create_res = adapter
        .execute_sql(
            "CREATE TABLE e2e_mysql_query_test (
                id INT PRIMARY KEY,
                label VARCHAR(64) NOT NULL,
                price DECIMAL(10, 2) NOT NULL,
                active TINYINT(1) NOT NULL,
                meta JSON NULL,
                created_at DATETIME NULL,
                note VARCHAR(64) NULL
            )",
        )
        .await
        .expect("CREATE TABLE failed");
    assert_eq!(create_res.row_count, 0);
    assert!(create_res.affected_rows.is_some());

    // DML: INSERT
    let ins_res = adapter
        .execute_sql(
            "INSERT INTO e2e_mysql_query_test (id, label, price, active, meta, created_at, note) VALUES
             (1, 'Widget', 19.95, 1, '{\"color\":\"blue\"}', '2026-01-15 10:30:00', 'first'),
             (2, 'Gadget', 42.50, 0, NULL, NULL, NULL)",
        )
        .await
        .expect("INSERT failed");
    assert_eq!(ins_res.affected_rows, Some(2));

    // DML: UPDATE
    let upd_res = adapter
        .execute_sql("UPDATE e2e_mysql_query_test SET price = 24.99 WHERE id = 1")
        .await
        .expect("UPDATE failed");
    assert_eq!(upd_res.affected_rows, Some(1));

    // SELECT with multiple MySQL types + NULLs
    let sel_res = adapter
        .execute_sql(
            "SELECT id, label, price, active, meta, created_at, note
             FROM e2e_mysql_query_test
             ORDER BY id ASC",
        )
        .await
        .expect("SELECT failed");
    assert_eq!(sel_res.row_count, 2);
    assert_eq!(sel_res.columns.len(), 7);
    assert_eq!(sel_res.rows[0][0], json!(1));
    assert_eq!(sel_res.rows[0][1], json!("Widget"));
    assert_eq!(sel_res.rows[0][2], json!("24.99"));
    assert_eq!(sel_res.rows[0][3], json!(true));
    assert!(sel_res.rows[0][4]
        .as_str()
        .unwrap_or("")
        .contains("blue"));
    assert!(sel_res.rows[0][5]
        .as_str()
        .unwrap_or("")
        .starts_with("2026-01-15"));
    assert_eq!(sel_res.rows[0][6], json!("first"));

    assert_eq!(sel_res.rows[1][0], json!(2));
    assert_eq!(sel_res.rows[1][3], json!(false));
    assert_eq!(sel_res.rows[1][4], serde_json::Value::Null);
    assert_eq!(sel_res.rows[1][5], serde_json::Value::Null);
    assert_eq!(sel_res.rows[1][6], serde_json::Value::Null);

    // SHOW / DESCRIBE
    let desc_res = adapter
        .execute_sql("DESCRIBE e2e_mysql_query_test")
        .await
        .expect("DESCRIBE failed");
    assert_eq!(desc_res.row_count, 7);

    // DML: DELETE
    let del_res = adapter
        .execute_sql("DELETE FROM e2e_mysql_query_test WHERE id = 2")
        .await
        .expect("DELETE failed");
    assert_eq!(del_res.affected_rows, Some(1));

    // Error handling: syntax error & nonexistent table
    let syntax_err = adapter.execute_sql("SELECT FROM WHERE ???").await;
    assert!(syntax_err.is_err());
    assert!(
        syntax_err.unwrap_err().contains("SQL error:"),
        "Expected 'SQL error:' prefix"
    );

    let missing_tbl_err = adapter
        .execute_sql("SELECT * FROM e2e_mysql_nonexistent_table_xyz")
        .await;
    assert!(missing_tbl_err.is_err());

    // Cleanup
    let _ = adapter
        .execute_sql("DROP TABLE IF EXISTS e2e_mysql_query_test")
        .await;
    adapter.close().await;
}

/// 5. Data grid operations: pagination, sorting, filtering, distinct values, inline update, insert, delete.
#[tokio::test]
async fn e2e_mysql_data_grid_pagination_sorting_filtering_and_crud() {
    let cfg = mysql_config("e2e-mysql-grid", false);
    let adapter = MysqlAdapter::connect(&cfg)
        .await
        .expect("Failed to connect to MySQL");

    let table = "e2e_mysql_grid_test";
    let _ = adapter
        .execute_sql(&format!("DROP TABLE IF EXISTS {}", table))
        .await;

    adapter
        .execute_sql(&format!(
            "CREATE TABLE {} (
                id INT PRIMARY KEY,
                name VARCHAR(64) NOT NULL,
                category VARCHAR(32) NOT NULL,
                score INT NOT NULL,
                notes VARCHAR(128) NULL
            )",
            table
        ))
        .await
        .expect("CREATE TABLE grid test failed");

    adapter
        .execute_sql(&format!(
            "INSERT INTO {} (id, name, category, score, notes) VALUES
             (1, 'Alpha-1', 'alpha', 10, 'n1'),
             (2, 'Alpha-2', 'alpha', 30, 'n2'),
             (3, 'Alpha-3', 'alpha', 20, 'n3'),
             (4, 'Beta-1',  'beta',  50, 'n4'),
             (5, 'Beta-2',  'beta',  40, NULL),
             (6, 'Gamma-1', 'gamma', 60, 'n6'),
             (7, 'Gamma-2', 'gamma', 70, 'n7')",
            table
        ))
        .await
        .expect("Seed grid test failed");

    // Pagination: page 1 (limit 3, offset 0)
    let page1 = adapter
        .query_table_data(table, None, Some("id ASC"), 3, 0)
        .await
        .expect("page 1 failed");
    assert_eq!(page1.rows.len(), 3);
    assert_eq!(page1.has_more, Some(true));
    assert_eq!(page1.total_count, Some(7));
    assert_eq!(page1.rows[0][0], json!(1));
    assert_eq!(page1.rows[2][0], json!(3));

    // Pagination: page 2 (limit 3, offset 3)
    let page2 = adapter
        .query_table_data(table, None, Some("id ASC"), 3, 3)
        .await
        .expect("page 2 failed");
    assert_eq!(page2.rows.len(), 3);
    assert_eq!(page2.has_more, Some(true));
    assert_eq!(page2.rows[0][0], json!(4));

    // Pagination: page 3 (limit 3, offset 6) -> last 1 row
    let page3 = adapter
        .query_table_data(table, None, Some("id ASC"), 3, 6)
        .await
        .expect("page 3 failed");
    assert_eq!(page3.rows.len(), 1);
    assert_eq!(page3.has_more, Some(false));
    assert_eq!(page3.rows[0][0], json!(7));

    // Sorting: score DESC
    let sorted = adapter
        .query_table_data(table, None, Some("score DESC, id ASC"), 4, 0)
        .await
        .expect("sorted query failed");
    let scores: Vec<i64> = sorted
        .rows
        .iter()
        .map(|r| r[3].as_i64().unwrap())
        .collect();
    assert_eq!(scores, vec![70, 60, 50, 40]);

    // Filtering: WHERE category = 'alpha' AND score >= 20
    let filtered = adapter
        .query_table_data(
            table,
            Some("category = 'alpha' AND score >= 20"),
            Some("score ASC"),
            10,
            0,
        )
        .await
        .expect("filtered query failed");
    assert_eq!(filtered.rows.len(), 2);
    assert_eq!(filtered.total_count, Some(2));
    assert_eq!(filtered.has_more, Some(false));
    assert_eq!(filtered.rows[0][1], json!("Alpha-3"));
    assert_eq!(filtered.rows[1][1], json!("Alpha-2"));

    // Distinct values
    let distinct = adapter
        .get_distinct_values(table, "category")
        .await
        .expect("get_distinct_values failed");
    assert_eq!(distinct.len(), 3);
    assert!(distinct
        .iter()
        .any(|d| d.value.as_deref() == Some("alpha") && d.count == 3));

    // Inline cell update (update name and set notes to NULL)
    let mut pk2 = HashMap::new();
    pk2.insert("id".to_string(), json!(2));
    let edits = vec![
        CellEdit {
            row_primary_key: pk2.clone(),
            column: "name".to_string(),
            new_value: json!("Alpha-2-Edited"),
        },
        CellEdit {
            row_primary_key: pk2.clone(),
            column: "notes".to_string(),
            new_value: serde_json::Value::Null,
        },
    ];
    let upd_stmts = adapter
        .apply_table_edits(table, &edits, &[], &[])
        .await
        .expect("apply_table_edits UPDATE failed");
    assert_eq!(upd_stmts.len(), 2);

    let after_upd = adapter
        .query_table_data(table, Some("id = 2"), None, 10, 0)
        .await
        .expect("verify update failed");
    assert_eq!(after_upd.rows[0][1], json!("Alpha-2-Edited"));
    assert_eq!(after_upd.rows[0][4], serde_json::Value::Null);

    // Row insert via apply_table_edits
    let mut new_row = HashMap::new();
    new_row.insert("id".to_string(), json!(8));
    new_row.insert("name".to_string(), json!("Delta-1"));
    new_row.insert("category".to_string(), json!("delta"));
    new_row.insert("score".to_string(), json!(80));
    new_row.insert("notes".to_string(), json!("inserted"));
    let ins_stmts = adapter
        .apply_table_edits(table, &[], &[new_row], &[])
        .await
        .expect("apply_table_edits INSERT failed");
    assert_eq!(ins_stmts.len(), 1);

    let after_ins = adapter
        .query_table_data(table, Some("id = 8"), None, 10, 0)
        .await
        .expect("verify insert failed");
    assert_eq!(after_ins.rows.len(), 1);
    assert_eq!(after_ins.rows[0][1], json!("Delta-1"));

    // Row delete via apply_table_edits
    let mut pk8 = HashMap::new();
    pk8.insert("id".to_string(), json!(8));
    let del_stmts = adapter
        .apply_table_edits(table, &[], &[], &[pk8])
        .await
        .expect("apply_table_edits DELETE failed");
    assert_eq!(del_stmts.len(), 1);

    let after_del = adapter
        .query_table_data(table, Some("id = 8"), None, 10, 0)
        .await
        .expect("verify delete failed");
    assert_eq!(after_del.rows.len(), 0);

    // Cleanup
    let _ = adapter
        .execute_sql(&format!("DROP TABLE IF EXISTS {}", table))
        .await;
    adapter.close().await;
}
