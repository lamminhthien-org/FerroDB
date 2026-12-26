use ferrolensdb_lib::db::postgres::PostgresAdapter;
use ferrolensdb_lib::db::DatabaseAdapter;
use ferrolensdb_lib::models::{
    ConnectionConfig, CreateEventTriggerRequest, CreateRoleRequest, CreateTablespaceRequest,
    DbEngine, RolePermissionGrant, RolePermissionUpdateRequest, UpdateRoleRequest,
};

fn pg_test_config() -> ConnectionConfig {
    ConnectionConfig {
        id: "e2e-pg-admin".to_string(),
        name: "E2E Postgres Admin".to_string(),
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
async fn e2e_postgres_roles_lifecycle_memberships_and_permissions() {
    let config = pg_test_config();
    let adapter = PostgresAdapter::connect(&config)
        .await
        .expect("Failed to connect to local Postgres test container on port 5439");

    let user_role = "e2e_marketing_user";
    let group_role = "e2e_marketing_group";

    // Clean up any leftovers from previous runs
    let _ = adapter.drop_role(user_role).await;
    let _ = adapter.drop_role(group_role).await;

    // 1. Create user role (LOGIN) and group role (NOLOGIN)
    adapter
        .create_role(&CreateRoleRequest {
            name: user_role.to_string(),
            password: Some("secret123".to_string()),
            is_user: true,
        })
        .await
        .expect("create_role user should succeed");

    adapter
        .create_role(&CreateRoleRequest {
            name: group_role.to_string(),
            password: None,
            is_user: false,
        })
        .await
        .expect("create_role group should succeed");

    // 2. Get role details & verify defaults + DDL
    let details = adapter
        .get_role_details(user_role)
        .await
        .expect("get_role_details should succeed");
    assert!(details.oid > 0, "Expected positive OID");
    assert_eq!(details.name, user_role);
    assert!(details.can_login, "Expected LOGIN for is_user=true");
    assert!(details.inherit, "Expected INHERIT by default");
    assert!(!details.is_superuser);
    assert_eq!(details.conn_limit, -1);
    assert!(details.ddl.contains("CREATE ROLE"));
    assert!(details.ddl.contains("LOGIN"));
    assert!(details.ddl.contains("CONNECTION LIMIT -1;"));

    // 3. Update role attributes, description, conn_limit, valid_until
    adapter
        .update_role(&UpdateRoleRequest {
            name: user_role.to_string(),
            description: Some("E2E marketing role".to_string()),
            is_superuser: false,
            inherit: true,
            create_role: false,
            create_db: true,
            can_login: true,
            replication: false,
            bypass_rls: false,
            conn_limit: 5,
            valid_until: Some("2030-01-01 00:00:00+00".to_string()),
            password: None,
        })
        .await
        .expect("update_role should succeed");

    let updated = adapter
        .get_role_details(user_role)
        .await
        .expect("get_role_details after update should succeed");
    assert_eq!(updated.description.as_deref(), Some("E2E marketing role"));
    assert!(updated.create_db);
    assert_eq!(updated.conn_limit, 5);
    assert!(
        updated
            .valid_until
            .as_deref()
            .unwrap_or("")
            .starts_with("2030-01-01"),
        "Unexpected valid_until: {:?}",
        updated.valid_until
    );
    assert!(updated.ddl.contains("CREATEDB"));
    assert!(updated.ddl.contains("CONNECTION LIMIT 5"));
    assert!(updated.ddl.contains("VALID UNTIL"));

    // 4. Role membership: GRANT group_role TO user_role
    adapter
        .set_role_membership(group_role, user_role, true)
        .await
        .expect("grant membership should succeed");

    let user_after_grant = adapter
        .get_role_details(user_role)
        .await
        .expect("get_role_details user after grant");
    assert!(
        user_after_grant.roles.iter().any(|r| r == group_role),
        "Expected user_role to be member of group_role: {:?}",
        user_after_grant.roles
    );

    let group_after_grant = adapter
        .get_role_details(group_role)
        .await
        .expect("get_role_details group after grant");
    assert!(
        group_after_grant.members.iter().any(|m| m == user_role),
        "Expected group_role to have user_role as member: {:?}",
        group_after_grant.members
    );

    // Revoke membership
    adapter
        .set_role_membership(group_role, user_role, false)
        .await
        .expect("revoke membership should succeed");

    let user_after_revoke = adapter
        .get_role_details(user_role)
        .await
        .expect("get_role_details user after revoke");
    assert!(!user_after_revoke.roles.iter().any(|r| r == group_role));

    // 5. Role permissions on a public table
    let meta = adapter
        .get_schema_metadata(&config.id)
        .await
        .expect("get_schema_metadata failed");
    let public_table = meta
        .schemas
        .iter()
        .find(|s| s.name == "public")
        .and_then(|s| s.tables.first())
        .cloned()
        .expect("Expected at least one table in public schema");

    adapter
        .update_role_permissions(&RolePermissionUpdateRequest {
            role_name: user_role.to_string(),
            schema: "public".to_string(),
            object_name: public_table.clone(),
            object_type: "table".to_string(),
            grants: vec![
                RolePermissionGrant {
                    privilege: "SELECT".to_string(),
                    with_grant: true,
                },
                RolePermissionGrant {
                    privilege: "INSERT".to_string(),
                    with_grant: false,
                },
            ],
            revokes: vec![],
        })
        .await
        .expect("grant permissions should succeed");

    let perms = adapter
        .get_role_permissions(user_role, "public", &public_table, "table")
        .await
        .expect("get_role_permissions should succeed");

    let select_perm = perms
        .iter()
        .find(|p| p.privilege == "SELECT")
        .expect("SELECT entry");
    assert!(select_perm.granted, "Expected SELECT to be granted");
    assert!(select_perm.with_grant, "Expected SELECT WITH GRANT OPTION");

    let insert_perm = perms
        .iter()
        .find(|p| p.privilege == "INSERT")
        .expect("INSERT entry");
    assert!(insert_perm.granted, "Expected INSERT to be granted");
    assert!(!insert_perm.with_grant, "Expected INSERT without grant option");

    // Revoke permissions so role can be cleanly dropped
    adapter
        .update_role_permissions(&RolePermissionUpdateRequest {
            role_name: user_role.to_string(),
            schema: "public".to_string(),
            object_name: public_table.clone(),
            object_type: "table".to_string(),
            grants: vec![],
            revokes: vec!["SELECT".to_string(), "INSERT".to_string()],
        })
        .await
        .expect("revoke permissions should succeed");

    let perms_after_revoke = adapter
        .get_role_permissions(user_role, "public", &public_table, "table")
        .await
        .expect("get_role_permissions after revoke should succeed");
    assert!(
        !perms_after_revoke
            .iter()
            .find(|p| p.privilege == "SELECT")
            .unwrap()
            .granted
    );

    // 6. Drop roles
    adapter
        .drop_role(user_role)
        .await
        .expect("drop_role user should succeed");
    adapter
        .drop_role(group_role)
        .await
        .expect("drop_role group should succeed");

    let meta_after = adapter
        .get_schema_metadata(&config.id)
        .await
        .expect("get_schema_metadata after drop");
    assert!(!meta_after.roles.iter().any(|r| r.name == user_role));
    assert!(!meta_after.roles.iter().any(|r| r.name == group_role));

    adapter.close().await;
}

#[tokio::test]
async fn e2e_postgres_event_triggers_lifecycle() {
    let config = pg_test_config();
    let adapter = PostgresAdapter::connect(&config)
        .await
        .expect("Failed to connect to local Postgres test container on port 5439");

    let trigger_name = "e2e_ddl_audit_trigger";
    let fn_name = "public.e2e_noop_evt_fn";

    let _ = adapter.drop_event_trigger(trigger_name).await;
    adapter
        .execute_sql(&format!(
            "CREATE OR REPLACE FUNCTION {}() RETURNS event_trigger LANGUAGE plpgsql AS $$ BEGIN END; $$;",
            fn_name
        ))
        .await
        .expect("create event trigger function should succeed");

    adapter
        .create_event_trigger(&CreateEventTriggerRequest {
            name: trigger_name.to_string(),
            event: "ddl_command_start".to_string(),
            function_name: fn_name.to_string(),
            tags: Some(vec!["CREATE TABLE".to_string(), "ALTER TABLE".to_string()]),
        })
        .await
        .expect("create_event_trigger should succeed");

    let meta = adapter
        .get_schema_metadata(&config.id)
        .await
        .expect("get_schema_metadata failed");
    assert!(
        meta.event_triggers.iter().any(|t| t == trigger_name),
        "Expected {} in event_triggers: {:?}",
        trigger_name,
        meta.event_triggers
    );

    adapter
        .drop_event_trigger(trigger_name)
        .await
        .expect("drop_event_trigger should succeed");

    let meta_after = adapter
        .get_schema_metadata(&config.id)
        .await
        .expect("get_schema_metadata after drop failed");
    assert!(!meta_after.event_triggers.iter().any(|t| t == trigger_name));

    let _ = adapter
        .execute_sql(&format!("DROP FUNCTION IF EXISTS {}();", fn_name))
        .await;

    adapter.close().await;
}

#[tokio::test]
async fn e2e_postgres_tablespaces_lifecycle() {
    let config = pg_test_config();
    let adapter = PostgresAdapter::connect(&config)
        .await
        .expect("Failed to connect to local Postgres test container on port 5439");

    let ts_name = "e2e_test_tablespace";
    let ts_location = "/tmp/ferrodb_e2e_ts";

    let _ = adapter.drop_tablespace(ts_name).await;

    adapter
        .create_tablespace(&CreateTablespaceRequest {
            name: ts_name.to_string(),
            location: ts_location.to_string(),
            owner: Some("testuser".to_string()),
        })
        .await
        .expect("create_tablespace should succeed");

    let meta = adapter
        .get_schema_metadata(&config.id)
        .await
        .expect("get_schema_metadata failed");
    assert!(
        meta.tablespaces.iter().any(|t| t == ts_name),
        "Expected {} in tablespaces: {:?}",
        ts_name,
        meta.tablespaces
    );

    adapter
        .drop_tablespace(ts_name)
        .await
        .expect("drop_tablespace should succeed");

    let meta_after = adapter
        .get_schema_metadata(&config.id)
        .await
        .expect("get_schema_metadata after drop failed");
    assert!(!meta_after.tablespaces.iter().any(|t| t == ts_name));

    adapter.close().await;
}
