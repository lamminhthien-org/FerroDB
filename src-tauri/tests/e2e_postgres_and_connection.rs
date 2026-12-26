use ferrolensdb_lib::db::postgres::PostgresAdapter;
use ferrolensdb_lib::db::DatabaseAdapter;
use ferrolensdb_lib::models::{ConnectionConfig, DbEngine};

fn pg_test_config() -> ConnectionConfig {
    ConnectionConfig {
        id: "e2e-pg-test".to_string(),
        name: "E2E Postgres".to_string(),
        folder: "Local".to_string(),
        engine: DbEngine::Postgres,
        driver_id: "postgres".to_string(),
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

#[tokio::test]
async fn e2e_postgres_full_schema_tree_and_extensions() {
    let config = pg_test_config();
    let adapter = PostgresAdapter::connect(&config)
        .await
        .expect("Failed to connect to local Postgres test container on port 5439");

    let meta = adapter
        .get_schema_metadata(&config.id)
        .await
        .expect("get_schema_metadata failed");

    // 1. Schemas folder with 'public'
    assert!(
        !meta.schemas.is_empty(),
        "Expected at least one schema in SchemaMetadata.schemas"
    );
    let public_schema = meta
        .schemas
        .iter()
        .find(|s| s.name == "public")
        .expect("Expected 'public' schema");
    assert!(
        !public_schema.tables.is_empty(),
        "Expected tables in public schema"
    );
    assert!(
        !public_schema.data_types.is_empty(),
        "Expected data types in public schema"
    );

    // 2. Storage -> Tablespaces
    assert!(
        meta.tablespaces.iter().any(|t| t == "pg_default"),
        "Expected pg_default in tablespaces: {:?}",
        meta.tablespaces
    );
    assert!(
        meta.tablespaces.iter().any(|t| t == "pg_global"),
        "Expected pg_global in tablespaces: {:?}",
        meta.tablespaces
    );

    // 3. System Info -> Settings
    assert!(
        !meta.settings.is_empty(),
        "Expected pg_settings to be populated"
    );

    // 4. Roles
    let testuser_role = meta
        .roles
        .iter()
        .find(|r| r.name == "testuser")
        .expect("Expected 'testuser' in roles");
    assert!(testuser_role.can_login, "Expected testuser to have login");

    // 5. Database Properties (pg_database)
    let db_props = meta
        .database_properties
        .as_ref()
        .expect("Expected database_properties to be populated");
    assert_eq!(db_props.name, "ferrodb_test");
    assert_eq!(db_props.default_tablespace.as_deref(), Some("pg_default"));
    assert_eq!(db_props.encoding.as_deref(), Some("UTF8"));
    assert!(db_props.allow_connect);
    assert_eq!(db_props.connection_limit, -1);

    // 6. Extensions: installed list & install/drop lifecycle with schema
    let plpgsql = meta
        .extensions
        .iter()
        .find(|e| e.name == "plpgsql" && e.installed)
        .expect("Expected plpgsql to be installed");
    assert!(
        plpgsql.relocatable.is_some(),
        "Expected relocatable flag to be populated for installed extension"
    );

    // Pick an available extension (e.g. citext or uuid-ossp or pgcrypto) not yet installed
    if let Some(avail) = meta
        .extensions
        .iter()
        .find(|e| !e.installed && (e.name == "uuid-ossp" || e.name == "pgcrypto" || e.name == "citext"))
    {
        let ext_name = avail.name.clone();
        adapter
            .install_extension(&ext_name, Some("public"))
            .await
            .expect("install_extension should succeed");

        let refreshed = adapter
            .get_schema_metadata(&config.id)
            .await
            .expect("refresh after install failed");
        assert!(
            refreshed
                .extensions
                .iter()
                .any(|e| e.name == ext_name && e.installed),
            "Expected {} to be marked installed after install_extension",
            ext_name
        );

        adapter
            .drop_extension(&ext_name)
            .await
            .expect("drop_extension should succeed");

        let after_drop = adapter
            .get_schema_metadata(&config.id)
            .await
            .expect("refresh after drop failed");
        assert!(
            after_drop
                .extensions
                .iter()
                .any(|e| e.name == ext_name && !e.installed),
            "Expected {} to be marked not installed after drop_extension",
            ext_name
        );
    }

    adapter.close().await;
}

#[test]
fn e2e_edit_connection_preserves_id_and_updates_fields() {
    let original = pg_test_config();
    let mut edited = original.clone();
    edited.name = "E2E Postgres Renamed".to_string();
    edited.folder = "Production".to_string();
    edited.port = Some(5432);
    edited.password = None; // Simulates leaving password blank on edit

    let json = serde_json::to_string(&edited).expect("serialize edited config");
    let roundtrip: ConnectionConfig =
        serde_json::from_str(&json).expect("deserialize edited config");

    assert_eq!(roundtrip.id, original.id);
    assert_eq!(roundtrip.name, "E2E Postgres Renamed");
    assert_eq!(roundtrip.folder, "Production");
    assert_eq!(roundtrip.port, Some(5432));
    assert!(roundtrip.has_password);
    assert!(roundtrip.password.is_none());
}
