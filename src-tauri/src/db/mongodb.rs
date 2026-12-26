//! MongoDB and Amazon DocumentDB [`DatabaseAdapter`] implementation.
//!
//! Powered by the native async Rust `mongodb` driver with Rustls TLS,
//! built-in AWS DocumentDB global CA bundle (`aws-docdb-global-bundle.pem`),
//! and full SQL-script query translation via [`crate::db::mongo_sql`].

use crate::db::mongo_sql::{
    bson_to_json, bson_type_name, documents_to_query_result, execute_sql_script, json_to_bson,
    parse_order_by_clause, parse_where_clause,
};
use crate::db::{matches_query, DatabaseAdapter};
use crate::models::{
    CellEdit, ColumnInfo, ConnectionConfig, DataTypeInfo, DbEngine, DistinctValueCount,
    ExtensionInfo, IndexInfo, KeyInfo, QueryResult, SchemaMetadata, SearchHit, TableMetadata,
};
use async_trait::async_trait;
use futures_util::TryStreamExt;
use mongodb::bson::{doc, Bson, Document};
use mongodb::options::{ClientOptions, Credential, ServerAddress, Tls, TlsOptions};
use mongodb::Client;
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::OnceLock;
use std::time::{Duration, Instant};

/// Official AWS RDS / Amazon DocumentDB global CA bundle embedded at compile time.
pub const AWS_DOCDB_GLOBAL_CA_PEM: &str =
    include_str!("../../certs/aws-docdb-global-bundle.pem");

static CACHED_CA_PATH: OnceLock<Result<PathBuf, String>> = OnceLock::new();

/// Materializes the built-in AWS DocumentDB CA bundle to a cached file on disk
/// so the `mongodb` driver's `TlsOptions::ca_file_path` can load it directly.
pub fn ensure_aws_docdb_ca_file() -> Result<PathBuf, String> {
    CACHED_CA_PATH
        .get_or_init(|| {
            let base_dir = dirs::data_local_dir()
                .or_else(dirs::cache_dir)
                .unwrap_or_else(std::env::temp_dir)
                .join("ferrolensdb")
                .join("certs");
            std::fs::create_dir_all(&base_dir)
                .map_err(|e| format!("Failed to create cert cache dir: {}", e))?;
            let path = base_dir.join("aws-docdb-global-bundle.pem");
            let needs_write = match std::fs::metadata(&path) {
                Ok(meta) => meta.len() as usize != AWS_DOCDB_GLOBAL_CA_PEM.len(),
                Err(_) => true,
            };
            if needs_write {
                std::fs::write(&path, AWS_DOCDB_GLOBAL_CA_PEM)
                    .map_err(|e| format!("Failed to write AWS DocumentDB CA bundle: {}", e))?;
            }
            Ok(path)
        })
        .clone()
}

pub struct MongoAdapter {
    client: Client,
    engine: DbEngine,
    database_name: String,
    read_only: bool,
}

impl MongoAdapter {
    pub async fn connect(config: &ConnectionConfig) -> Result<Self, String> {
        let is_docdb = config.engine == DbEngine::Documentdb;
        let props = config.driver_properties.as_ref();

        let mut options = if let Some(uri) = props
            .and_then(|p| p.get("uri").or_else(|| p.get("connectionString")))
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
        {
            ClientOptions::parse(uri)
                .await
                .map_err(|e| format!("Invalid MongoDB connection URI: {}", e))?
        } else if let Some(host_str) = config
            .host
            .as_deref()
            .map(|s| s.trim())
            .filter(|s| s.starts_with("mongodb://") || s.starts_with("mongodb+srv://"))
        {
            ClientOptions::parse(host_str)
                .await
                .map_err(|e| format!("Invalid MongoDB connection URI: {}", e))?
        } else {
            let host = config
                .host
                .as_deref()
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .unwrap_or("localhost");
            let port = config.port.unwrap_or(27017);
            let mut opts = ClientOptions::builder()
                .hosts(vec![ServerAddress::Tcp {
                    host: host.to_string(),
                    port: Some(port),
                }])
                .build();

            if let Some(user) = config
                .username
                .as_deref()
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
            {
                let auth_source = props
                    .and_then(|p| p.get("authSource"))
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
                    .or_else(|| {
                        if is_docdb {
                            Some("admin".to_string())
                        } else {
                            Some("admin".to_string())
                        }
                    });
                opts.credential = Some(
                    Credential::builder()
                        .username(user.to_string())
                        .password(config.password.clone())
                        .source(auth_source)
                        .build(),
                );
            }
            opts
        };

        // AWS DocumentDB requires retryWrites=false
        if is_docdb {
            options.retry_writes = Some(false);
        }
        if let Some(rw) = props.and_then(|p| p.get("retryWrites")) {
            if let Ok(b) = rw.parse::<bool>() {
                options.retry_writes = Some(b);
            }
        }
        if let Some(dc) = props.and_then(|p| p.get("directConnection")) {
            if let Ok(b) = dc.parse::<bool>() {
                options.direct_connection = Some(b);
            }
        }
        if let Some(rs) = props
            .and_then(|p| p.get("replicaSet"))
            .filter(|s| !s.trim().is_empty())
        {
            options.repl_set_name = Some(rs.trim().to_string());
        }

        // Configure TLS / SSL (with built-in AWS DocumentDB CA bundle)
        let default_ssl = if is_docdb { "verify-ca" } else { "disable" };
        let ssl_mode = config
            .ssl_mode
            .as_deref()
            .unwrap_or(default_ssl)
            .to_lowercase();

        let custom_ca_file = props
            .and_then(|p| p.get("tlsCAFile").or_else(|| p.get("sslCA")))
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .map(PathBuf::from);

        let allow_invalid_certs_prop = props
            .and_then(|p| p.get("tlsAllowInvalidCertificates"))
            .and_then(|v| v.parse::<bool>().ok());

        match ssl_mode.as_str() {
            "disable" | "off" | "false" => {
                // Keep whatever URI specified, or disabled
                if options.tls.is_none() {
                    options.tls = Some(Tls::Disabled);
                }
            }
            "allow-invalid" | "insecure" => {
                let tls_opts = TlsOptions::builder()
                    .allow_invalid_certificates(Some(true))
                    .build();
                options.tls = Some(Tls::Enabled(tls_opts));
            }
            "prefer" | "require" | "verify-ca" | "verify-full" | "true" | "on" => {
                let ca_path_opt = if let Some(ca_path) = custom_ca_file {
                    Some(ca_path)
                } else if is_docdb || ssl_mode == "verify-ca" || ssl_mode == "verify-full" {
                    // Use built-in AWS DocumentDB global CA bundle automatically!
                    ensure_aws_docdb_ca_file().ok()
                } else {
                    None
                };

                let allow_invalid = if let Some(allow_certs) = allow_invalid_certs_prop {
                    Some(allow_certs)
                } else if ssl_mode == "require" && !is_docdb {
                    Some(true)
                } else {
                    None
                };

                let tls_opts = TlsOptions::builder()
                    .ca_file_path(ca_path_opt)
                    .allow_invalid_certificates(allow_invalid)
                    .build();
                options.tls = Some(Tls::Enabled(tls_opts));
            }
            _ => {}
        }

        options.connect_timeout = Some(Duration::from_secs(10));
        options.server_selection_timeout = Some(Duration::from_secs(10));
        options.app_name = Some("FerroLensDB".to_string());

        let db_name = if !config.database.trim().is_empty() {
            config.database.trim().to_string()
        } else if let Some(uri_db) = options.default_database.clone() {
            uri_db
        } else {
            "admin".to_string()
        };

        let client = Client::with_options(options)
            .map_err(|e| format!("Failed to initialize MongoDB client: {}", e))?;

        // Verify connectivity with a ping command
        client
            .database(&db_name)
            .run_command(doc! { "ping": 1 })
            .await
            .map_err(|e| {
                let label = if is_docdb {
                    "Amazon DocumentDB"
                } else {
                    "MongoDB"
                };
                format!("{} connection failed: {}", label, e)
            })?;

        Ok(Self {
            client,
            engine: config.engine.clone(),
            database_name: db_name,
            read_only: config.read_only.unwrap_or(false),
        })
    }

    fn db(&self) -> mongodb::Database {
        self.client.database(&self.database_name)
    }

    fn bson_data_types() -> Vec<DataTypeInfo> {
        vec![
            DataTypeInfo { name: "objectId".to_string(), category: "string".to_string() },
            DataTypeInfo { name: "string".to_string(), category: "string".to_string() },
            DataTypeInfo { name: "int32".to_string(), category: "number".to_string() },
            DataTypeInfo { name: "int64".to_string(), category: "number".to_string() },
            DataTypeInfo { name: "double".to_string(), category: "number".to_string() },
            DataTypeInfo { name: "decimal128".to_string(), category: "number".to_string() },
            DataTypeInfo { name: "bool".to_string(), category: "boolean".to_string() },
            DataTypeInfo { name: "date".to_string(), category: "date".to_string() },
            DataTypeInfo { name: "array".to_string(), category: "other".to_string() },
            DataTypeInfo { name: "object".to_string(), category: "other".to_string() },
            DataTypeInfo { name: "binData".to_string(), category: "binary".to_string() },
        ]
    }
}

#[async_trait]
impl DatabaseAdapter for MongoAdapter {
    fn engine(&self) -> DbEngine {
        self.engine.clone()
    }

    async fn get_schema_metadata(&self, connection_id: &str) -> Result<SchemaMetadata, String> {
        let db = self.db();

        let databases = self
            .client
            .list_database_names()
            .await
            .unwrap_or_else(|_| vec![self.database_name.clone()]);

        let mut tables = Vec::new();
        let mut views = Vec::new();
        let mut indexes = Vec::new();

        let mut cursor = db
            .list_collections()
            .await
            .map_err(|e| format!("Failed to list collections: {}", e))?;

        while let Some(spec) = cursor
            .try_next()
            .await
            .map_err(|e| format!("Failed to read collection spec: {}", e))?
        {
            if spec.name.starts_with("system.") {
                continue;
            }
            match spec.collection_type {
                mongodb::results::CollectionType::View => views.push(spec.name.clone()),
                _ => tables.push(spec.name.clone()),
            }
        }
        tables.sort();
        views.sort();

        for coll_name in &tables {
            if let Ok(mut idx_cursor) = db.collection::<Document>(coll_name).list_indexes().await {
                while let Ok(Some(idx)) = idx_cursor.try_next().await {
                    let cols: Vec<String> = idx.keys.keys().cloned().collect();
                    let name = idx
                        .options
                        .as_ref()
                        .and_then(|o| o.name.clone())
                        .unwrap_or_else(|| cols.join("_"));
                    let unique = idx
                        .options
                        .as_ref()
                        .and_then(|o| o.unique)
                        .unwrap_or(name == "_id_");
                    indexes.push(IndexInfo {
                        name,
                        table_name: coll_name.clone(),
                        unique,
                        columns: cols,
                    });
                }
            }
        }

        Ok(SchemaMetadata {
            connection_id: connection_id.to_string(),
            engine: self.engine.clone(),
            database_name: self.database_name.clone(),
            tables,
            views,
            indexes,
            sequences: vec![],
            triggers: vec![],
            data_types: Self::bson_data_types(),
            extensions: vec![],
            schemas: vec![],
            event_triggers: vec![],
            event_trigger_details: vec![],
            publications: vec![],
            subscriptions: vec![],
            subscription_details: vec![],
            tablespaces: vec![],
            foreign_data_wrappers: vec![],
            foreign_servers: vec![],
            settings: vec![],
            roles: vec![],
            database_properties: None,
            databases,
        })
    }

    async fn get_table_metadata(&self, table_name: &str) -> Result<TableMetadata, String> {
        let db = self.db();
        let coll = db.collection::<Document>(table_name);

        let mut cursor = coll
            .find(doc! {})
            .limit(100)
            .await
            .map_err(|e| format!("Failed to sample collection '{}': {}", table_name, e))?;

        let mut field_types: HashMap<String, HashSet<String>> = HashMap::new();
        let mut field_counts: HashMap<String, usize> = HashMap::new();
        let mut total_docs = 0usize;

        while let Some(d) = cursor
            .try_next()
            .await
            .map_err(|e| format!("Cursor error: {}", e))?
        {
            total_docs += 1;
            for (k, v) in d.iter() {
                field_types
                    .entry(k.clone())
                    .or_default()
                    .insert(bson_type_name(v).to_string());
                *field_counts.entry(k.clone()).or_insert(0) += 1;
            }
        }

        let mut fields: Vec<String> = field_types.keys().cloned().collect();
        fields.sort_by(|a, b| {
            if a == "_id" {
                std::cmp::Ordering::Less
            } else if b == "_id" {
                std::cmp::Ordering::Greater
            } else {
                a.cmp(b)
            }
        });

        let columns: Vec<ColumnInfo> = fields
            .iter()
            .enumerate()
            .map(|(idx, f)| {
                let mut types: Vec<String> = field_types
                    .get(f)
                    .map(|s| s.iter().cloned().collect())
                    .unwrap_or_default();
                types.sort();
                let count = *field_counts.get(f).unwrap_or(&0);
                ColumnInfo {
                    name: f.clone(),
                    ordinal: (idx + 1) as i64,
                    data_type: types.join(" | "),
                    length: None,
                    not_null: f == "_id" || (total_docs > 0 && count == total_docs),
                    auto_increment: f == "_id",
                    default_value: None,
                    is_primary_key: f == "_id",
                    is_foreign_key: false,
                    description: None,
                }
            })
            .collect();

        let mut indexes = Vec::new();
        if let Ok(mut idx_cursor) = coll.list_indexes().await {
            while let Ok(Some(idx)) = idx_cursor.try_next().await {
                let cols: Vec<String> = idx.keys.keys().cloned().collect();
                let name = idx
                    .options
                    .as_ref()
                    .and_then(|o| o.name.clone())
                    .unwrap_or_else(|| cols.join("_"));
                let unique = idx
                    .options
                    .as_ref()
                    .and_then(|o| o.unique)
                    .unwrap_or(name == "_id_");
                indexes.push(IndexInfo {
                    name,
                    table_name: table_name.to_string(),
                    unique,
                    columns: cols,
                });
            }
        }

        let ddl_lines: Vec<String> = columns
            .iter()
            .map(|c| format!("  {}: {}", c.name, c.data_type))
            .collect();
        let ddl = format!(
            "// Inferred MongoDB Collection Schema ({} sampled docs)\ndb.createCollection(\"{}\");\n/* Fields:\n{}\n*/",
            total_docs,
            table_name,
            ddl_lines.join(",\n")
        );

        Ok(TableMetadata {
            name: table_name.to_string(),
            schema: Some(self.database_name.clone()),
            table_type: "COLLECTION".to_string(),
            description: None,
            columns,
            keys: vec![KeyInfo {
                name: "_id_".to_string(),
                key_type: "PRIMARY".to_string(),
                columns: vec!["_id".to_string()],
            }],
            foreign_keys: vec![],
            indexes,
            references: vec![],
            triggers: vec![],
            ddl,
        })
    }

    async fn query_table_data(
        &self,
        table_name: &str,
        where_clause: Option<&str>,
        order_by: Option<&str>,
        limit: i64,
        offset: i64,
    ) -> Result<QueryResult, String> {
        let start = Instant::now();
        let db = self.db();
        let coll = db.collection::<Document>(table_name);

        let filter = match where_clause {
            Some(w) if !w.trim().is_empty() => parse_where_clause(w)?,
            _ => Document::new(),
        };
        let sort = match order_by {
            Some(o) if !o.trim().is_empty() => Some(parse_order_by_clause(o)?),
            _ => None,
        };

        let total_count = coll.count_documents(filter.clone()).await.ok();

        let mut find_action = coll.find(filter).limit(limit + 1);
        if offset > 0 {
            find_action = find_action.skip(offset as u64);
        }
        if let Some(s) = sort {
            if !s.is_empty() {
                find_action = find_action.sort(s);
            }
        }

        let mut cursor = find_action
            .await
            .map_err(|e| format!("Failed to query collection '{}': {}", table_name, e))?;

        let mut docs = Vec::new();
        while let Some(d) = cursor
            .try_next()
            .await
            .map_err(|e| format!("Cursor error: {}", e))?
        {
            docs.push(d);
        }

        let has_more = docs.len() as i64 > limit;
        if has_more {
            docs.truncate(limit as usize);
        }

        let mut sql_desc = format!("SELECT * FROM {}", table_name);
        if let Some(w) = where_clause.filter(|s| !s.trim().is_empty()) {
            sql_desc.push_str(&format!(" WHERE {}", w));
        }
        if let Some(o) = order_by.filter(|s| !s.trim().is_empty()) {
            sql_desc.push_str(&format!(" ORDER BY {}", o));
        }
        sql_desc.push_str(&format!(" LIMIT {} OFFSET {}", limit, offset));

        let mut res = documents_to_query_result(&docs, None, &sql_desc, start);
        res.has_more = Some(has_more);
        res.total_count = total_count;
        Ok(res)
    }

    async fn get_distinct_values(
        &self,
        table_name: &str,
        column_name: &str,
    ) -> Result<Vec<DistinctValueCount>, String> {
        let coll = self.db().collection::<Document>(table_name);
        let pipeline = vec![
            doc! { "$group": { "_id": format!("${}", column_name), "count": { "$sum": 1 } } },
            doc! { "$sort": { "count": -1 } },
            doc! { "$limit": 500 },
        ];

        let mut cursor = coll
            .aggregate(pipeline)
            .await
            .map_err(|e| format!("Failed to get distinct values: {}", e))?;

        let mut out = Vec::new();
        while let Some(d) = cursor
            .try_next()
            .await
            .map_err(|e| format!("Cursor error: {}", e))?
        {
            let val = match d.get("_id") {
                None | Some(Bson::Null) => None,
                Some(v) => {
                    let jv = bson_to_json(v);
                    match jv {
                        serde_json::Value::String(s) => Some(s),
                        other => Some(other.to_string()),
                    }
                }
            };
            let count = d
                .get_i64("count")
                .or_else(|_| d.get_i32("count").map(|i| i as i64))
                .unwrap_or(0);
            out.push(DistinctValueCount { value: val, count });
        }
        Ok(out)
    }

    async fn execute_sql(&self, sql: &str) -> Result<QueryResult, String> {
        execute_sql_script(&self.client, &self.database_name, sql).await
    }

    async fn execute_sql_in_schema(
        &self,
        sql: &str,
        schema: Option<&str>,
    ) -> Result<QueryResult, String> {
        let target_db = schema
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .unwrap_or(&self.database_name);
        execute_sql_script(&self.client, target_db, sql).await
    }

    async fn apply_table_edits(
        &self,
        table_name: &str,
        edits: &[CellEdit],
        inserts: &[HashMap<String, serde_json::Value>],
        deletes: &[HashMap<String, serde_json::Value>],
    ) -> Result<Vec<String>, String> {
        if self.read_only {
            return Err("Connection is read-only".to_string());
        }
        let coll = self.db().collection::<Document>(table_name);
        let mut executed = Vec::new();

        for edit in edits {
            if edit.row_primary_key.is_empty() {
                return Err("Cannot update document without _id".to_string());
            }
            let mut filter = Document::new();
            for (k, v) in &edit.row_primary_key {
                filter.insert(k.clone(), json_to_bson(v, k == "_id"));
            }
            let new_val = json_to_bson(&edit.new_value, edit.column == "_id");
            coll.update_one(filter.clone(), doc! { "$set": { &edit.column: new_val } })
                .await
                .map_err(|e| format!("MongoDB update_one failed: {}", e))?;
            executed.push(format!(
                "db.{}.updateOne({}, {{ $set: {{ \"{}\": {} }} }})",
                table_name, filter, edit.column, edit.new_value
            ));
        }

        for row in inserts {
            if row.is_empty() {
                continue;
            }
            let mut doc = Document::new();
            for (k, v) in row {
                doc.insert(k.clone(), json_to_bson(v, k == "_id"));
            }
            coll.insert_one(doc.clone())
                .await
                .map_err(|e| format!("MongoDB insert_one failed: {}", e))?;
            executed.push(format!("db.{}.insertOne({})", table_name, doc));
        }

        for pk in deletes {
            if pk.is_empty() {
                return Err("Cannot delete document without _id".to_string());
            }
            let mut filter = Document::new();
            for (k, v) in pk {
                filter.insert(k.clone(), json_to_bson(v, k == "_id"));
            }
            coll.delete_one(filter.clone())
                .await
                .map_err(|e| format!("MongoDB delete_one failed: {}", e))?;
            executed.push(format!("db.{}.deleteOne({})", table_name, filter));
        }

        Ok(executed)
    }

    async fn list_extensions(&self) -> Result<Vec<ExtensionInfo>, String> {
        Ok(vec![])
    }

    async fn install_extension(&self, _name: &str, _schema: Option<&str>) -> Result<String, String> {
        Err("Extensions are not applicable to MongoDB / DocumentDB".to_string())
    }

    async fn update_extension(&self, _name: &str) -> Result<String, String> {
        Err("Extensions are not applicable to MongoDB / DocumentDB".to_string())
    }

    async fn drop_extension(&self, _name: &str) -> Result<String, String> {
        Err("Extensions are not applicable to MongoDB / DocumentDB".to_string())
    }

    async fn commit(&self) -> Result<(), String> {
        Ok(())
    }

    async fn rollback(&self) -> Result<(), String> {
        Ok(())
    }

    async fn search(
        &self,
        connection_id: &str,
        connection_name: &str,
        query: &str,
        mode: &str,
        max_rows: i64,
        case_sensitive: bool,
    ) -> Result<Vec<SearchHit>, String> {
        let mut hits = Vec::new();
        let db = self.db();
        let collections = db
            .list_collection_names()
            .await
            .map_err(|e| format!("Failed to list collections: {}", e))?;

        for coll_name in collections {
            if coll_name.starts_with("system.") {
                continue;
            }
            if mode == "metadata" || mode == "all" {
                if matches_query(&coll_name, query, case_sensitive) {
                    hits.push(SearchHit {
                        connection_id: connection_id.to_string(),
                        connection_name: connection_name.to_string(),
                        object_type: "COLLECTION".to_string(),
                        object_name: coll_name.clone(),
                        table_name: Some(coll_name.clone()),
                        snippet: None,
                    });
                }
            }
            if mode == "data" || mode == "all" {
                let coll = db.collection::<Document>(&coll_name);
                if let Ok(mut cursor) = coll.find(doc! {}).limit(max_rows.min(100)).await {
                    while let Ok(Some(d)) = cursor.try_next().await {
                        let text = d.to_string();
                        if matches_query(&text, query, case_sensitive) {
                            let id_str = d
                                .get("_id")
                                .map(|v| bson_to_json(v).to_string())
                                .unwrap_or_else(|| "doc".to_string());
                            hits.push(SearchHit {
                                connection_id: connection_id.to_string(),
                                connection_name: connection_name.to_string(),
                                object_type: "DATA".to_string(),
                                object_name: id_str,
                                table_name: Some(coll_name.clone()),
                                snippet: Some(text.chars().take(160).collect()),
                            });
                            if hits.len() >= max_rows as usize {
                                return Ok(hits);
                            }
                        }
                    }
                }
            }
        }
        Ok(hits)
    }

    async fn close(&self) {
        // mongodb::Client cleans up its connection pool on drop
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bundled_aws_docdb_ca_file_is_valid_pem_and_materializes() {
        assert!(AWS_DOCDB_GLOBAL_CA_PEM.contains("BEGIN CERTIFICATE"));
        let path = ensure_aws_docdb_ca_file().expect("should materialize AWS DocDB CA bundle");
        assert!(path.exists());
        let content = std::fs::read_to_string(&path).expect("should read CA bundle");
        assert!(content.contains("BEGIN CERTIFICATE"));
    }
}
