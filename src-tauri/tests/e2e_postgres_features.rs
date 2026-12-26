use ferrolensdb_lib::db::postgres::PostgresAdapter;
use ferrolensdb_lib::db::DatabaseAdapter;
use ferrolensdb_lib::models::{
    ConnectionConfig, CreateRoleRequest, DbEngine, RolePermissionGrant,
    RolePermissionUpdateRequest, UpdateRoleRequest,
};

fn pg_config_as(id: &str, username: &str, password: &str) -> ConnectionConfig {
    ConnectionConfig {
        id: id.to_string(),
        name: format!("E2E Postgres ({})", username),
        folder: "Local".to_string(),
        engine: DbEngine::Postgres,
        driver_id: "postgres".to_string(),
        host: Some("127.0.0.1".to_string()),
        port: Some(5439),
        database: "ferrodb_test".to_string(),
        username: Some(username.to_string()),
        password: Some(password.to_string()),
        save_password: true,
        has_password: true,
        ssl_mode: Some("disable".to_string()),
        read_only: Some(false),
        advanced: None,
        driver_properties: None,
    }
}

fn pg_admin_config() -> ConnectionConfig {
    pg_config_as("e2e-pg-features-admin", "testuser", "testpass")
}

/// 1. E2E test: Install, verify, use, update, and drop a PostgreSQL extension (`pgcrypto`).
#[tokio::test]
async fn e2e_postgres_extension_install_and_use() {
    let config = pg_admin_config();
    let adapter = PostgresAdapter::connect(&config)
        .await
        .expect("Failed to connect to local Postgres test container on port 5439");

    let ext_name = "pgcrypto";

    // Clean up if left over from an earlier run
    let _ = adapter.drop_extension(ext_name).await;

    // Verify pgcrypto is listed as available and not installed
    let exts_before = adapter
        .list_extensions()
        .await
        .expect("list_extensions should succeed");
    let pgcrypto_before = exts_before
        .iter()
        .find(|e| e.name == ext_name)
        .expect("pgcrypto should be available in postgres:17-alpine");
    assert!(
        !pgcrypto_before.installed,
        "Expected pgcrypto to be uninstalled before test"
    );

    // Install extension into public schema
    adapter
        .install_extension(ext_name, Some("public"))
        .await
        .expect("install_extension(pgcrypto) should succeed");

    // Verify it shows as installed in both list_extensions and get_schema_metadata
    let exts_after = adapter
        .list_extensions()
        .await
        .expect("list_extensions after install should succeed");
    let pgcrypto_after = exts_after
        .iter()
        .find(|e| e.name == ext_name)
        .expect("pgcrypto should be listed");
    assert!(pgcrypto_after.installed, "Expected pgcrypto to be installed");
    assert!(
        pgcrypto_after.installed_version.is_some(),
        "Expected installed_version to be populated"
    );

    let meta = adapter
        .get_schema_metadata(&config.id)
        .await
        .expect("get_schema_metadata should succeed");
    assert!(
        meta.extensions
            .iter()
            .any(|e| e.name == ext_name && e.installed),
        "Expected pgcrypto to be installed in schema metadata"
    );

    // Use the extension: compute SHA-256 digest and crypt() hash
    let res = adapter
        .execute_sql(
            "SELECT encode(digest('ferrodb-e2e', 'sha256'), 'hex') AS sha256_hex, \
             crypt('my-secret', gen_salt('bf', 4)) AS bcrypt_hash",
        )
        .await
        .expect("Using pgcrypto functions should succeed");
    assert_eq!(res.rows.len(), 1);
    let sha256_hex = res.rows[0][0].as_str().expect("sha256_hex string");
    let bcrypt_hash = res.rows[0][1].as_str().expect("bcrypt_hash string");
    assert_eq!(sha256_hex.len(), 64, "SHA-256 hex should be 64 chars");
    assert!(
        bcrypt_hash.starts_with("$2"),
        "Expected bcrypt hash starting with $2, got {}",
        bcrypt_hash
    );

    // Update extension (no-op if already latest, should still succeed)
    adapter
        .update_extension(ext_name)
        .await
        .expect("update_extension(pgcrypto) should succeed");

    // Drop extension and verify it is no longer installed or usable
    adapter
        .drop_extension(ext_name)
        .await
        .expect("drop_extension(pgcrypto) should succeed");

    let exts_final = adapter
        .list_extensions()
        .await
        .expect("list_extensions after drop should succeed");
    let pgcrypto_final = exts_final
        .iter()
        .find(|e| e.name == ext_name)
        .expect("pgcrypto should still be listed as available");
    assert!(
        !pgcrypto_final.installed,
        "Expected pgcrypto to be uninstalled after drop"
    );

    let use_after_drop = adapter
        .execute_sql("SELECT encode(digest('ferrodb-e2e', 'sha256'), 'hex')")
        .await;
    assert!(
        use_after_drop.is_err(),
        "Calling digest() should fail after dropping pgcrypto"
    );

    adapter.close().await;
}

/// 2. E2E test: Create a DB trigger on a table, verify metadata discovery, and verify it fires on INSERT/UPDATE/DELETE.
#[tokio::test]
async fn e2e_postgres_db_trigger_lifecycle_and_execution() {
    let config = pg_admin_config();
    let adapter = PostgresAdapter::connect(&config)
        .await
        .expect("Failed to connect to local Postgres test container on port 5439");

    // Clean up any leftovers
    let _ = adapter
        .execute_sql("DROP TRIGGER IF EXISTS e2e_orders_audit_trg ON public.e2e_trigger_orders;")
        .await;
    let _ = adapter
        .execute_sql("DROP FUNCTION IF EXISTS public.e2e_audit_orders_fn();")
        .await;
    let _ = adapter
        .execute_sql("DROP TABLE IF EXISTS public.e2e_trigger_audit_log;")
        .await;
    let _ = adapter
        .execute_sql("DROP TABLE IF EXISTS public.e2e_trigger_orders;")
        .await;

    // Create tables
    adapter
        .execute_sql(
            "CREATE TABLE public.e2e_trigger_orders (
                id SERIAL PRIMARY KEY,
                item TEXT NOT NULL,
                qty INT NOT NULL
            );",
        )
        .await
        .expect("create e2e_trigger_orders should succeed");

    adapter
        .execute_sql(
            "CREATE TABLE public.e2e_trigger_audit_log (
                id SERIAL PRIMARY KEY,
                op TEXT NOT NULL,
                item TEXT NOT NULL,
                qty INT NOT NULL
            );",
        )
        .await
        .expect("create e2e_trigger_audit_log should succeed");

    // Create trigger function and trigger
    adapter
        .execute_sql(
            "CREATE OR REPLACE FUNCTION public.e2e_audit_orders_fn()
             RETURNS TRIGGER
             LANGUAGE plpgsql
             AS $$
             BEGIN
                 IF TG_OP = 'DELETE' THEN
                     INSERT INTO public.e2e_trigger_audit_log (op, item, qty)
                     VALUES (TG_OP, OLD.item, OLD.qty);
                     RETURN OLD;
                 ELSE
                     INSERT INTO public.e2e_trigger_audit_log (op, item, qty)
                     VALUES (TG_OP, NEW.item, NEW.qty);
                     RETURN NEW;
                 END IF;
             END;
             $$;",
        )
        .await
        .expect("create trigger function should succeed");

    adapter
        .execute_sql(
            "CREATE TRIGGER e2e_orders_audit_trg
             AFTER INSERT OR UPDATE OR DELETE ON public.e2e_trigger_orders
             FOR EACH ROW
             EXECUTE FUNCTION public.e2e_audit_orders_fn();",
        )
        .await
        .expect("create trigger should succeed");

    // Verify trigger is discovered in schema metadata and table schema
    let meta = adapter
        .get_schema_metadata(&config.id)
        .await
        .expect("get_schema_metadata should succeed");
    assert!(
        meta.triggers
            .iter()
            .any(|t| t.name == "e2e_orders_audit_trg" && t.table_name == "e2e_trigger_orders"),
        "Expected e2e_orders_audit_trg in schema metadata triggers: {:?}",
        meta.triggers
    );

    let table_schema = adapter
        .get_table_metadata("e2e_trigger_orders")
        .await
        .expect("get_table_metadata should succeed");
    assert!(
        table_schema
            .triggers
            .iter()
            .any(|t| t.name == "e2e_orders_audit_trg"),
        "Expected e2e_orders_audit_trg in table schema triggers: {:?}",
        table_schema.triggers
    );

    // Fire INSERT, UPDATE, DELETE and verify audit log rows
    adapter
        .execute_sql("INSERT INTO public.e2e_trigger_orders (item, qty) VALUES ('keyboard', 2);")
        .await
        .expect("INSERT should succeed");
    adapter
        .execute_sql("UPDATE public.e2e_trigger_orders SET qty = 5 WHERE item = 'keyboard';")
        .await
        .expect("UPDATE should succeed");
    adapter
        .execute_sql("DELETE FROM public.e2e_trigger_orders WHERE item = 'keyboard';")
        .await
        .expect("DELETE should succeed");

    let audit = adapter
        .execute_sql("SELECT op, item, qty FROM public.e2e_trigger_audit_log ORDER BY id ASC;")
        .await
        .expect("SELECT audit log should succeed");

    assert_eq!(audit.rows.len(), 3, "Expected 3 audit rows from trigger");
    assert_eq!(audit.rows[0][0].as_str(), Some("INSERT"));
    assert_eq!(audit.rows[0][1].as_str(), Some("keyboard"));
    assert_eq!(audit.rows[0][2].as_i64(), Some(2));

    assert_eq!(audit.rows[1][0].as_str(), Some("UPDATE"));
    assert_eq!(audit.rows[1][1].as_str(), Some("keyboard"));
    assert_eq!(audit.rows[1][2].as_i64(), Some(5));

    assert_eq!(audit.rows[2][0].as_str(), Some("DELETE"));
    assert_eq!(audit.rows[2][1].as_str(), Some("keyboard"));
    assert_eq!(audit.rows[2][2].as_i64(), Some(5));

    // Clean up
    let _ = adapter
        .execute_sql("DROP TRIGGER IF EXISTS e2e_orders_audit_trg ON public.e2e_trigger_orders;")
        .await;
    let _ = adapter
        .execute_sql("DROP FUNCTION IF EXISTS public.e2e_audit_orders_fn();")
        .await;
    let _ = adapter
        .execute_sql("DROP TABLE IF EXISTS public.e2e_trigger_audit_log;")
        .await;
    let _ = adapter
        .execute_sql("DROP TABLE IF EXISTS public.e2e_trigger_orders;")
        .await;

    adapter.close().await;
}

/// 3. E2E test: Create a user role, grant per-table permissions, and verify actual access enforcement as that user.
#[tokio::test]
async fn e2e_postgres_role_creation_and_per_table_grants() {
    let admin = PostgresAdapter::connect(&pg_admin_config())
        .await
        .expect("Failed to connect as admin");

    let role_name = "e2e_table_grant_user";
    let role_pass = "grantPass123!";
    let table_a = "e2e_grant_table_a";
    let table_b = "e2e_grant_table_b";

    // Clean up any leftovers
    let _ = admin
        .execute_sql(&format!("DROP TABLE IF EXISTS public.{};", table_a))
        .await;
    let _ = admin
        .execute_sql(&format!("DROP TABLE IF EXISTS public.{};", table_b))
        .await;
    let _ = admin.drop_role(role_name).await;

    // Create two tables with seed data
    admin
        .execute_sql(&format!(
            "CREATE TABLE public.{} (id SERIAL PRIMARY KEY, label TEXT NOT NULL);",
            table_a
        ))
        .await
        .expect("create table_a should succeed");
    admin
        .execute_sql(&format!(
            "INSERT INTO public.{} (label) VALUES ('alpha');",
            table_a
        ))
        .await
        .expect("seed table_a should succeed");

    admin
        .execute_sql(&format!(
            "CREATE TABLE public.{} (id SERIAL PRIMARY KEY, secret TEXT NOT NULL);",
            table_b
        ))
        .await
        .expect("create table_b should succeed");
    admin
        .execute_sql(&format!(
            "INSERT INTO public.{} (secret) VALUES ('classified');",
            table_b
        ))
        .await
        .expect("seed table_b should succeed");

    // Create login user role
    admin
        .create_role(&CreateRoleRequest {
            name: role_name.to_string(),
            password: Some(role_pass.to_string()),
            is_user: true,
        })
        .await
        .expect("create_role should succeed");

    // Connect as the newly created user
    let user_adapter =
        PostgresAdapter::connect(&pg_config_as("e2e-pg-grant-user", role_name, role_pass))
            .await
            .expect("Newly created user should be able to connect");

    // Before grants: access to both tables should be denied
    let denied_a = user_adapter
        .execute_sql(&format!("SELECT * FROM public.{}", table_a))
        .await;
    assert!(
        denied_a.is_err(),
        "Expected SELECT on table_a to be denied before grant"
    );

    let denied_b = user_adapter
        .execute_sql(&format!("SELECT * FROM public.{}", table_b))
        .await;
    assert!(
        denied_b.is_err(),
        "Expected SELECT on table_b to be denied before grant"
    );

    // Grant SELECT and INSERT on table_a ONLY (plus sequence usage for SERIAL insert)
    admin
        .update_role_permissions(&RolePermissionUpdateRequest {
            role_name: role_name.to_string(),
            schema: "public".to_string(),
            object_name: table_a.to_string(),
            object_type: "table".to_string(),
            grants: vec![
                RolePermissionGrant {
                    privilege: "SELECT".to_string(),
                    with_grant: false,
                },
                RolePermissionGrant {
                    privilege: "INSERT".to_string(),
                    with_grant: false,
                },
            ],
            revokes: vec![],
        })
        .await
        .expect("grant SELECT/INSERT on table_a should succeed");

    admin
        .execute_sql(&format!(
            "GRANT USAGE, SELECT ON SEQUENCE public.{}_id_seq TO {};",
            table_a, role_name
        ))
        .await
        .expect("grant sequence usage should succeed");

    // Verify user can SELECT and INSERT on table_a, but NOT DELETE on table_a, and NOT SELECT on table_b
    let sel_a = user_adapter
        .execute_sql(&format!("SELECT label FROM public.{}", table_a))
        .await
        .expect("SELECT on table_a should succeed after grant");
    assert_eq!(sel_a.rows.len(), 1);
    assert_eq!(sel_a.rows[0][0].as_str(), Some("alpha"));

    user_adapter
        .execute_sql(&format!(
            "INSERT INTO public.{} (label) VALUES ('beta');",
            table_a
        ))
        .await
        .expect("INSERT on table_a should succeed after grant");

    let del_a = user_adapter
        .execute_sql(&format!("DELETE FROM public.{} WHERE label = 'beta';", table_a))
        .await;
    assert!(
        del_a.is_err(),
        "DELETE on table_a should be denied (only SELECT/INSERT granted)"
    );

    let still_denied_b = user_adapter
        .execute_sql(&format!("SELECT * FROM public.{}", table_b))
        .await;
    assert!(
        still_denied_b.is_err(),
        "SELECT on table_b should still be denied"
    );

    // Now grant SELECT on table_b and verify user can read it
    admin
        .update_role_permissions(&RolePermissionUpdateRequest {
            role_name: role_name.to_string(),
            schema: "public".to_string(),
            object_name: table_b.to_string(),
            object_type: "table".to_string(),
            grants: vec![RolePermissionGrant {
                privilege: "SELECT".to_string(),
                with_grant: false,
            }],
            revokes: vec![],
        })
        .await
        .expect("grant SELECT on table_b should succeed");

    let sel_b = user_adapter
        .execute_sql(&format!("SELECT secret FROM public.{}", table_b))
        .await
        .expect("SELECT on table_b should succeed after grant");
    assert_eq!(sel_b.rows.len(), 1);
    assert_eq!(sel_b.rows[0][0].as_str(), Some("classified"));

    // Clean up
    user_adapter.close().await;
    let _ = admin
        .execute_sql(&format!("DROP TABLE IF EXISTS public.{};", table_a))
        .await;
    let _ = admin
        .execute_sql(&format!("DROP TABLE IF EXISTS public.{};", table_b))
        .await;
    admin
        .drop_role(role_name)
        .await
        .expect("drop_role should succeed");
    admin.close().await;
}

/// 4. E2E test: Set role expiration (`VALID UNTIL`) and verify login succeeds before expiry and fails after expiry.
#[tokio::test]
async fn e2e_postgres_role_expiration_time() {
    let admin = PostgresAdapter::connect(&pg_admin_config())
        .await
        .expect("Failed to connect as admin");

    let role_name = "e2e_expiring_role_user";
    let role_pass = "expirePass123!";

    // Clean up any leftovers
    let _ = admin.drop_role(role_name).await;

    // Create login user role
    admin
        .create_role(&CreateRoleRequest {
            name: role_name.to_string(),
            password: Some(role_pass.to_string()),
            is_user: true,
        })
        .await
        .expect("create_role should succeed");

    // 1. Set expiration to a future timestamp
    admin
        .update_role(&UpdateRoleRequest {
            name: role_name.to_string(),
            description: Some("Temporary access role".to_string()),
            is_superuser: false,
            inherit: true,
            create_role: false,
            create_db: false,
            can_login: true,
            replication: false,
            bypass_rls: false,
            conn_limit: -1,
            valid_until: Some("2035-01-01 00:00:00+00".to_string()),
            password: None,
        })
        .await
        .expect("update_role with future valid_until should succeed");

    let details_future = admin
        .get_role_details(role_name)
        .await
        .expect("get_role_details should succeed");
    assert!(
        details_future
            .valid_until
            .as_deref()
            .unwrap_or("")
            .starts_with("2035-01-01"),
        "Expected valid_until to start with 2035-01-01, got {:?}",
        details_future.valid_until
    );
    assert!(
        details_future.ddl.contains("VALID UNTIL"),
        "Expected VALID UNTIL in role DDL"
    );

    // Login should SUCCEED while unexpired
    let user_ok = PostgresAdapter::connect(&pg_config_as("e2e-pg-exp-ok", role_name, role_pass))
        .await
        .expect("Unexpired role should be able to log in");
    let ping = user_ok
        .execute_sql("SELECT 1 AS ok")
        .await
        .expect("Query as unexpired role should succeed");
    assert_eq!(ping.rows[0][0].as_i64(), Some(1));
    user_ok.close().await;

    // 2. Set expiration to a past timestamp
    admin
        .update_role(&UpdateRoleRequest {
            name: role_name.to_string(),
            description: Some("Expired access role".to_string()),
            is_superuser: false,
            inherit: true,
            create_role: false,
            create_db: false,
            can_login: true,
            replication: false,
            bypass_rls: false,
            conn_limit: -1,
            valid_until: Some("2020-01-01 00:00:00+00".to_string()),
            password: None,
        })
        .await
        .expect("update_role with past valid_until should succeed");

    let details_past = admin
        .get_role_details(role_name)
        .await
        .expect("get_role_details after expiry update should succeed");
    assert!(
        details_past
            .valid_until
            .as_deref()
            .unwrap_or("")
            .starts_with("2020-01-01"),
        "Expected valid_until to start with 2020-01-01, got {:?}",
        details_past.valid_until
    );

    // Login should FAIL now that the role is expired
    let expired_conn =
        PostgresAdapter::connect(&pg_config_as("e2e-pg-exp-fail", role_name, role_pass)).await;
    assert!(
        expired_conn.is_err(),
        "Expected login to fail for expired role"
    );

    // 3. Clear expiration (valid_until: None) and description (description: None) on expired role
    admin
        .update_role(&UpdateRoleRequest {
            name: role_name.to_string(),
            description: None,
            is_superuser: false,
            inherit: true,
            create_role: false,
            create_db: false,
            can_login: true,
            replication: false,
            bypass_rls: false,
            conn_limit: -1,
            valid_until: None,
            password: None,
        })
        .await
        .expect("update_role clearing valid_until and description should succeed");

    let details_cleared = admin
        .get_role_details(role_name)
        .await
        .expect("get_role_details after clearing valid_until and description should succeed");
    assert!(
        details_cleared.valid_until.is_none()
            || details_cleared.valid_until.as_deref() == Some("infinity"),
        "Expected valid_until to be None or 'infinity' after clearing, got {:?}",
        details_cleared.valid_until
    );
    assert_eq!(
        details_cleared.description, None,
        "Expected description to be None after clearing"
    );

    let user_cleared =
        PostgresAdapter::connect(&pg_config_as("e2e-pg-exp-cleared", role_name, role_pass))
            .await
            .expect("Role with cleared expiration should be able to log in again");
    user_cleared.close().await;

    // 4. Extend expiration back to future and verify login works again
    admin
        .update_role(&UpdateRoleRequest {
            name: role_name.to_string(),
            description: Some("Renewed access role".to_string()),
            is_superuser: false,
            inherit: true,
            create_role: false,
            create_db: false,
            can_login: true,
            replication: false,
            bypass_rls: false,
            conn_limit: -1,
            valid_until: Some("2035-12-31 23:59:59+00".to_string()),
            password: None,
        })
        .await
        .expect("update_role to renew valid_until should succeed");

    let user_renewed =
        PostgresAdapter::connect(&pg_config_as("e2e-pg-exp-renewed", role_name, role_pass))
            .await
            .expect("Renewed role should be able to log in again");
    user_renewed.close().await;

    // Clean up
    admin
        .drop_role(role_name)
        .await
        .expect("drop_role should succeed");
    admin.close().await;
}
