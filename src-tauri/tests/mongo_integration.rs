//! Comprehensive integration tests for MongoDB & Amazon DocumentDB adapter
//! and the SQL-to-MongoDB query engine against Docker `ferrodb-mongo-test` (port 27019).

use ferrolensdb_lib::db::mongodb::{ensure_aws_docdb_ca_file, MongoAdapter};
use ferrolensdb_lib::db::DatabaseAdapter;
use ferrolensdb_lib::models::{CellEdit, ConnectionConfig, DbEngine};
use serde_json::json;
use std::collections::HashMap;

fn mongo_test_config(engine: DbEngine) -> ConnectionConfig {
    ConnectionConfig {
        id: "test-mongo".to_string(),
        name: "Docker Mongo Test".to_string(),
        folder: "Test".to_string(),
        engine,
        driver_id: "mongodb".to_string(),
        host: Some("127.0.0.1".to_string()),
        port: Some(27019),
        database: "ferrodb_test".to_string(),
        username: Some("testuser".to_string()),
        password: Some("testpass".to_string()),
        save_password: true,
        has_password: true,
        ssl_mode: Some("disable".to_string()),
        read_only: Some(false),
        advanced: None,
        driver_properties: Some(HashMap::from([(
            "authSource".to_string(),
            "admin".to_string(),
        )])),
    }
}

#[tokio::test]
async fn mongo_and_documentdb_end_to_end_sql_and_crud() {
    // 1. Verify built-in AWS DocumentDB CA bundle is embedded and valid
    let ca_path = ensure_aws_docdb_ca_file().expect("AWS DocDB CA bundle should materialize");
    assert!(ca_path.exists());

    // 2. Connect using MongoDB engine
    let adapter = MongoAdapter::connect(&mongo_test_config(DbEngine::Mongodb))
        .await
        .expect("Should connect to Docker MongoDB on 127.0.0.1:27019");
    assert_eq!(adapter.engine(), DbEngine::Mongodb);

    // 3. Connect using DocumentDB engine mode (verifies retryWrites=false & DocDB codepath)
    let docdb_adapter = MongoAdapter::connect(&mongo_test_config(DbEngine::Documentdb))
        .await
        .expect("Should connect in DocumentDB mode");
    assert_eq!(docdb_adapter.engine(), DbEngine::Documentdb);

    // 4. Schema metadata
    let schema = adapter
        .get_schema_metadata("test-mongo")
        .await
        .expect("get_schema_metadata");
    assert!(schema.tables.contains(&"users".to_string()));
    assert!(schema.tables.contains(&"orders".to_string()));
    assert!(schema.tables.contains(&"products".to_string()));
    assert!(schema.indexes.iter().any(|i| i.name == "idx_users_email"));

    // 5. Table metadata (inferred columns + indexes)
    let users_meta = adapter
        .get_table_metadata("users")
        .await
        .expect("get_table_metadata(users)");
    assert_eq!(users_meta.table_type, "COLLECTION");
    assert!(users_meta.columns.iter().any(|c| c.name == "_id" && c.is_primary_key));
    assert!(users_meta.columns.iter().any(|c| c.name == "email"));
    assert!(users_meta.columns.iter().any(|c| c.name == "address"));

    // 6. query_table_data with SQL WHERE + ORDER BY + pagination
    let grid = adapter
        .query_table_data("users", Some("status = 'active' AND age >= 27"), Some("age DESC"), 2, 0)
        .await
        .expect("query_table_data");
    assert_eq!(grid.row_count, 2);
    assert_eq!(grid.has_more, Some(true));
    assert_eq!(grid.total_count, Some(4));

    // 7. Distinct values
    let distinct_tiers = adapter
        .get_distinct_values("users", "tier")
        .await
        .expect("get_distinct_values");
    assert!(distinct_tiers.len() >= 3);

    // 8. SQL utility commands: SHOW DATABASES, SHOW TABLES, DESCRIBE
    let dbs = adapter.execute_sql("SHOW DATABASES").await.expect("SHOW DATABASES");
    assert!(dbs.rows.iter().any(|r| r[0] == json!("ferrodb_test")));

    let tbls = adapter.execute_sql("SHOW TABLES").await.expect("SHOW TABLES");
    assert!(tbls.rows.iter().any(|r| r[0] == json!("users")));

    let desc = adapter.execute_sql("DESCRIBE users").await.expect("DESCRIBE users");
    assert!(desc.rows.iter().any(|r| r[0] == json!("email")));

    // 9. SQL SELECT with nested dot-notation, ILIKE, IN, BETWEEN
    let hanoi = adapter
        .execute_sql("SELECT name, address.city FROM users WHERE address.city = 'Hanoi' ORDER BY name ASC")
        .await
        .expect("nested field SELECT");
    assert_eq!(hanoi.row_count, 2);
    assert_eq!(hanoi.rows[0][0], json!("Bob Tran"));
    assert_eq!(hanoi.rows[1][0], json!("Diana Pham"));

    let gmail = adapter
        .execute_sql("SELECT name, email FROM users WHERE email ILIKE '%@gmail.com' ORDER BY age ASC")
        .await
        .expect("ILIKE query");
    assert_eq!(gmail.row_count, 2);
    assert_eq!(gmail.rows[0][0], json!("Bob Tran"));

    let between = adapter
        .execute_sql("SELECT sku, price FROM products WHERE price BETWEEN 300 AND 1200 ORDER BY price ASC")
        .await
        .expect("BETWEEN query");
    assert_eq!(between.row_count, 3);

    // 10. SQL GROUP BY + Aggregations + HAVING
    let agg = adapter
        .execute_sql(
            "SELECT status, COUNT(*) AS order_count, SUM(total) AS total_rev \
             FROM orders GROUP BY status HAVING total_rev > 500 ORDER BY total_rev DESC",
        )
        .await
        .expect("GROUP BY + HAVING query");
    assert_eq!(agg.row_count, 2);
    assert_eq!(agg.rows[0][0], json!("paid"));
    assert_eq!(agg.rows[0][1], json!(4));

    // 11. SQL INNER JOIN ($lookup + $unwind)
    let joined = adapter
        .execute_sql(
            "SELECT u.name, o.order_id, o.total \
             FROM users u INNER JOIN orders o ON u.user_id = o.user_id \
             WHERE o.status = 'paid' ORDER BY o.total DESC LIMIT 3",
        )
        .await
        .expect("INNER JOIN query");
    assert_eq!(joined.row_count, 3);
    assert_eq!(joined.rows[0][0], json!("Alice Nguyen"));
    assert_eq!(joined.rows[0][2].as_f64(), Some(2499.0));

    // 12. Multi-statement SQL script (DDL + DML + SELECT)
    let script = r#"
        DROP TABLE IF EXISTS temp_sql_script_test;
        CREATE TABLE temp_sql_script_test (sku VARCHAR, qty INT);
        INSERT INTO temp_sql_script_test (sku, qty) VALUES ('ITEM-A', 10), ('ITEM-B', 25), ('ITEM-C', 5);
        UPDATE temp_sql_script_test SET qty = 99 WHERE sku = 'ITEM-A';
        DELETE FROM temp_sql_script_test WHERE sku = 'ITEM-C';
        SELECT sku, qty FROM temp_sql_script_test ORDER BY sku ASC;
    "#;
    let script_res = adapter.execute_sql(script).await.expect("multi-statement SQL script");
    assert_eq!(script_res.row_count, 2);
    assert_eq!(script_res.rows[0][0], json!("ITEM-A"));
    assert_eq!(script_res.rows[0][1], json!(99));
    assert_eq!(script_res.rows[1][0], json!("ITEM-B"));
    assert_eq!(script_res.rows[1][1], json!(25));

    // 13. Inline table edits (apply_table_edits: insert, update, delete)
    let mut ins_doc = HashMap::new();
    ins_doc.insert("_id".to_string(), json!("custom-edit-id"));
    ins_doc.insert("sku".to_string(), json!("ITEM-D"));
    ins_doc.insert("qty".to_string(), json!(42));

    adapter
        .apply_table_edits("temp_sql_script_test", &[], &[ins_doc], &[])
        .await
        .expect("apply_table_edits insert");

    let mut pk = HashMap::new();
    pk.insert("_id".to_string(), json!("custom-edit-id"));
    let edit = CellEdit {
        row_primary_key: pk.clone(),
        column: "qty".to_string(),
        new_value: json!(77),
    };
    adapter
        .apply_table_edits("temp_sql_script_test", &[edit], &[], &[])
        .await
        .expect("apply_table_edits update");

    let verify_edit = adapter
        .execute_sql("SELECT qty FROM temp_sql_script_test WHERE _id = 'custom-edit-id'")
        .await
        .expect("verify edit");
    assert_eq!(verify_edit.rows[0][0], json!(77));

    adapter
        .apply_table_edits("temp_sql_script_test", &[], &[], &[pk])
        .await
        .expect("apply_table_edits delete");

    // Clean up temp collection
    adapter
        .execute_sql("DROP TABLE IF EXISTS temp_sql_script_test")
        .await
        .expect("cleanup temp collection");

    // 14. Native MongoDB JSON command
    let ping = adapter
        .execute_sql(r#"{ "ping": 1 }"#)
        .await
        .expect("native JSON ping command");
    assert_eq!(ping.row_count, 1);

    // 15. Search
    let hits = adapter
        .search("test-mongo", "Docker Mongo", "Alice", "all", 20, false)
        .await
        .expect("search");
    assert!(!hits.is_empty());
}
