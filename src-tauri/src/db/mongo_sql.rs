//! SQL-to-MongoDB query translator and executor.
//!
//! Translates standard SQL scripts (`SELECT`, `INSERT`, `UPDATE`, `DELETE`, `JOIN`,
//! `GROUP BY`, `HAVING`, `ORDER BY`, `LIMIT`, `OFFSET`, `CREATE TABLE`, `DROP TABLE`,
//! `CREATE INDEX`, `SHOW TABLES`, `SHOW DATABASES`, `DESCRIBE`) into native MongoDB
//! CRUD and Aggregation Pipeline operations.

use crate::models::{QueryColumn, QueryResult};
use futures_util::TryStreamExt;
use mongodb::bson::{doc, oid::ObjectId, Bson, Document};
use mongodb::{Client, Database, IndexModel};
use serde_json::{json, Value as JsonValue};
use sqlparser::ast::{
    BinaryOperator, Expr, FunctionArg, FunctionArgExpr, FunctionArguments, GroupByExpr,
    JoinConstraint, JoinOperator, ObjectName, Query, SelectItem, SetExpr, Statement, TableFactor,
    UnaryOperator, Value as SqlValue,
};
use sqlparser::dialect::GenericDialect;
use sqlparser::parser::Parser;
use std::collections::{HashMap, HashSet};
use std::time::Instant;

/// Convert a BSON value to a JSON value suitable for the DataGrid UI.
pub fn bson_to_json(val: &Bson) -> JsonValue {
    match val {
        Bson::Null | Bson::Undefined => JsonValue::Null,
        Bson::Boolean(b) => JsonValue::Bool(*b),
        Bson::Int32(i) => json!(i),
        Bson::Int64(i) => json!(i),
        Bson::Double(f) => {
            if f.is_finite() {
                json!(f)
            } else {
                JsonValue::String(f.to_string())
            }
        }
        Bson::String(s) => JsonValue::String(s.clone()),
        Bson::ObjectId(oid) => JsonValue::String(oid.to_hex()),
        Bson::DateTime(dt) => JsonValue::String(dt.try_to_rfc3339_string().unwrap_or_else(|_| dt.to_string())),
        Bson::Decimal128(d) => JsonValue::String(d.to_string()),
        Bson::Binary(bin) => JsonValue::String(format!("Binary({} bytes)", bin.bytes.len())),
        Bson::RegularExpression(re) => JsonValue::String(format!("/{}/{}", re.pattern, re.options)),
        Bson::Timestamp(ts) => JsonValue::String(format!("Timestamp({}, {})", ts.time, ts.increment)),
        Bson::Array(arr) => JsonValue::Array(arr.iter().map(bson_to_json).collect()),
        Bson::Document(d) => {
            let mut map = serde_json::Map::new();
            for (k, v) in d.iter() {
                map.insert(k.clone(), bson_to_json(v));
            }
            JsonValue::Object(map)
        }
        other => JsonValue::String(other.to_string()),
    }
}

/// Convert a JSON value to BSON. If `is_id_field` is true and the value is a 24-char hex string,
/// converts it to an `ObjectId`.
pub fn json_to_bson(val: &JsonValue, is_id_field: bool) -> Bson {
    match val {
        JsonValue::Null => Bson::Null,
        JsonValue::Bool(b) => Bson::Boolean(*b),
        JsonValue::Number(n) => {
            if let Some(i) = n.as_i64() {
                if i >= i32::MIN as i64 && i <= i32::MAX as i64 {
                    Bson::Int32(i as i32)
                } else {
                    Bson::Int64(i)
                }
            } else if let Some(f) = n.as_f64() {
                Bson::Double(f)
            } else {
                Bson::String(n.to_string())
            }
        }
        JsonValue::String(s) => {
            if is_id_field && s.len() == 24 {
                if let Ok(oid) = ObjectId::parse_str(s) {
                    return Bson::ObjectId(oid);
                }
            }
            Bson::String(s.clone())
        }
        JsonValue::Array(arr) => Bson::Array(arr.iter().map(|v| json_to_bson(v, false)).collect()),
        JsonValue::Object(map) => {
            let mut doc = Document::new();
            for (k, v) in map {
                doc.insert(k.clone(), json_to_bson(v, k == "_id"));
            }
            Bson::Document(doc)
        }
    }
}

/// Infer a human-readable BSON type name for a BSON value.
pub fn bson_type_name(val: &Bson) -> &'static str {
    match val {
        Bson::Null | Bson::Undefined => "null",
        Bson::Boolean(_) => "bool",
        Bson::Int32(_) => "int32",
        Bson::Int64(_) => "int64",
        Bson::Double(_) => "double",
        Bson::String(_) => "string",
        Bson::ObjectId(_) => "objectId",
        Bson::DateTime(_) => "date",
        Bson::Decimal128(_) => "decimal128",
        Bson::Array(_) => "array",
        Bson::Document(_) => "object",
        Bson::Binary(_) => "binData",
        Bson::RegularExpression(_) => "regex",
        Bson::Timestamp(_) => "timestamp",
        _ => "bson",
    }
}

/// Parse a SQL WHERE clause fragment (without the leading `WHERE`) into a MongoDB filter `Document`.
pub fn parse_where_clause(where_clause: &str) -> Result<Document, String> {
    let trimmed = where_clause.trim();
    if trimmed.is_empty() {
        return Ok(Document::new());
    }
    // Support raw JSON filter if user types `{ "status": "active" }` in the filter bar
    if trimmed.starts_with('{') {
        let json_val: JsonValue =
            serde_json::from_str(trimmed).map_err(|e| format!("Invalid JSON filter: {}", e))?;
        return match json_to_bson(&json_val, false) {
            Bson::Document(d) => Ok(d),
            _ => Err("JSON filter must be an object".to_string()),
        };
    }

    let synthetic_sql = format!("SELECT * FROM __dummy WHERE {}", trimmed);
    let stmts = Parser::parse_sql(&GenericDialect {}, &synthetic_sql)
        .map_err(|e| format!("Invalid WHERE clause: {}", e))?;
    if let Some(Statement::Query(q)) = stmts.first() {
        if let SetExpr::Select(sel) = q.body.as_ref() {
            if let Some(selection) = &sel.selection {
                return expr_to_mongo_filter(selection);
            }
        }
    }
    Ok(Document::new())
}

/// Parse a SQL ORDER BY fragment (e.g. `created_at DESC, name ASC`) into a MongoDB sort `Document`.
pub fn parse_order_by_clause(order_by: &str) -> Result<Document, String> {
    let trimmed = order_by.trim();
    if trimmed.is_empty() {
        return Ok(Document::new());
    }
    let mut sort_doc = Document::new();
    for part in trimmed.split(',') {
        let tokens: Vec<&str> = part.trim().split_whitespace().collect();
        if tokens.is_empty() {
            continue;
        }
        let field = tokens[0].trim_matches(|c| c == '"' || c == '`' || c == '\'');
        let dir = if tokens.len() > 1 && tokens[1].eq_ignore_ascii_case("DESC") {
            -1
        } else {
            1
        };
        sort_doc.insert(field.to_string(), dir);
    }
    Ok(sort_doc)
}

/// Execute a SQL script (single or multiple `;`-separated statements) or raw MongoDB JSON command.
pub async fn execute_sql_script(
    client: &Client,
    default_db: &str,
    sql: &str,
) -> Result<QueryResult, String> {
    let start = Instant::now();
    let trimmed = sql.trim();
    if trimmed.is_empty() {
        return Err("Query cannot be empty".to_string());
    }

    // Native MongoDB JSON command support: `{ "ping": 1 }` or `{ "find": "users", "filter": {...} }`
    if trimmed.starts_with('{') {
        return execute_raw_json_command(client, default_db, trimmed, start).await;
    }

    let mut current_db_name = default_db.to_string();

    // Check for MongoDB-friendly utility commands (single statement)
    let upper = trimmed.trim_end_matches(';').trim().to_uppercase();
    if upper == "SHOW DATABASES" || upper == "SHOW DBS" {
        return exec_show_databases(client, sql, start).await;
    }
    if upper == "SHOW TABLES" || upper == "SHOW COLLECTIONS" {
        return exec_show_collections(&client.database(&current_db_name), sql, start).await;
    }
    if upper.starts_with("DESCRIBE ") || upper.starts_with("DESC ") {
        let coll = trimmed
            .trim_end_matches(';')
            .split_whitespace()
            .nth(1)
            .unwrap_or("")
            .trim_matches(|c| c == '"' || c == '`');
        if !coll.is_empty() {
            return exec_describe_collection(&client.database(&current_db_name), coll, sql, start)
                .await;
        }
    }

    let statements = Parser::parse_sql(&GenericDialect {}, trimmed)
        .map_err(|e| format!("SQL parse error: {}", e))?;

    if statements.is_empty() {
        return Err("No SQL statements found".to_string());
    }

    let mut last_result: Option<QueryResult> = None;
    let mut total_affected: u64 = 0;

    for stmt in statements {
        let db = client.database(&current_db_name);
        match stmt {
            Statement::Use(use_stmt) => {
                let db_name = use_stmt.to_string();
                let cleaned = db_name
                    .trim_start_matches("USE ")
                    .trim_start_matches("use ")
                    .trim()
                    .trim_matches(|c| c == '"' || c == '`')
                    .to_string();
                if !cleaned.is_empty() {
                    current_db_name = cleaned.clone();
                }
                last_result = Some(QueryResult {
                    columns: vec![QueryColumn {
                        name: "database".to_string(),
                        data_type: "string".to_string(),
                        is_primary_key: None,
                        is_foreign_key: None,
                    }],
                    rows: vec![vec![JsonValue::String(current_db_name.clone())]],
                    row_count: 1,
                    affected_rows: Some(0),
                    duration_ms: start.elapsed().as_millis() as u64,
                    sql: sql.to_string(),
                    has_more: Some(false),
                    total_count: Some(1),
                });
            }
            Statement::ShowTables { .. } => {
                last_result = Some(exec_show_collections(&db, sql, start).await?);
            }
            Statement::Query(query) => {
                last_result = Some(exec_select_query(client, &db, &query, sql, start).await?);
            }
            Statement::Insert(insert) => {
                let res = exec_insert(&db, &insert, sql, start).await?;
                total_affected += res.affected_rows.unwrap_or(0);
                last_result = Some(res);
            }
            Statement::Update {
                table,
                assignments,
                selection,
                ..
            } => {
                let res = exec_update(&db, &table.relation, &assignments, selection.as_ref(), sql, start).await?;
                total_affected += res.affected_rows.unwrap_or(0);
                last_result = Some(res);
            }
            Statement::Delete(delete) => {
                let res = exec_delete(&db, &delete, sql, start).await?;
                total_affected += res.affected_rows.unwrap_or(0);
                last_result = Some(res);
            }
            Statement::CreateTable(ct) => {
                let coll_name = object_name_to_collection(&ct.name);
                if !ct.if_not_exists
                    || !db
                        .list_collection_names()
                        .await
                        .unwrap_or_default()
                        .contains(&coll_name)
                {
                    db.create_collection(&coll_name)
                        .await
                        .map_err(|e| format!("Failed to create collection '{}': {}", coll_name, e))?;
                }
                last_result = Some(command_ok_result(
                    format!("Collection '{}' created", coll_name),
                    0,
                    sql,
                    start,
                ));
            }
            Statement::Drop {
                names, if_exists, ..
            } => {
                let mut dropped = Vec::new();
                for name in names {
                    let coll_name = object_name_to_collection(&name);
                    let res = db.collection::<Document>(&coll_name).drop().await;
                    if let Err(e) = res {
                        if !if_exists {
                            return Err(format!("Failed to drop '{}': {}", coll_name, e));
                        }
                    }
                    dropped.push(coll_name);
                }
                last_result = Some(command_ok_result(
                    format!("Dropped: {}", dropped.join(", ")),
                    0,
                    sql,
                    start,
                ));
            }
            Statement::CreateIndex(ci) => {
                let coll_name = object_name_to_collection(&ci.table_name);
                let mut keys = Document::new();
                for col in &ci.columns {
                    let field = expr_to_field_name(&col.expr)?;
                    let dir = if col.asc == Some(false) { -1 } else { 1 };
                    keys.insert(field, dir);
                }
                let mut opts = mongodb::options::IndexOptions::default();
                opts.unique = Some(ci.unique);
                if let Some(name) = ci.name {
                    opts.name = Some(object_name_to_collection(&name));
                }
                let model = IndexModel::builder().keys(keys).options(opts).build();
                db.collection::<Document>(&coll_name)
                    .create_index(model)
                    .await
                    .map_err(|e| format!("Failed to create index on '{}': {}", coll_name, e))?;
                last_result = Some(command_ok_result(
                    format!("Index created on '{}'", coll_name),
                    0,
                    sql,
                    start,
                ));
            }
            other => {
                return Err(format!(
                    "Unsupported SQL statement for MongoDB: {}",
                    other
                ));
            }
        }
    }

    let mut final_res = last_result.unwrap_or_else(|| {
        command_ok_result("OK".to_string(), total_affected, sql, start)
    });
    final_res.duration_ms = start.elapsed().as_millis() as u64;
    Ok(final_res)
}

async fn execute_raw_json_command(
    client: &Client,
    default_db: &str,
    json_str: &str,
    start: Instant,
) -> Result<QueryResult, String> {
    let val: JsonValue =
        serde_json::from_str(json_str).map_err(|e| format!("Invalid MongoDB JSON command: {}", e))?;
    let cmd_doc = match json_to_bson(&val, false) {
        Bson::Document(d) => d,
        _ => return Err("MongoDB command must be a JSON object".to_string()),
    };
    let db = client.database(default_db);
    let resp = db
        .run_command(cmd_doc)
        .await
        .map_err(|e| format!("MongoDB command failed: {}", e))?;

    // If response has cursor.firstBatch, display those documents as rows
    if let Ok(cursor) = resp.get_document("cursor") {
        if let Ok(batch) = cursor.get_array("firstBatch") {
            let docs: Vec<Document> = batch
                .iter()
                .filter_map(|b| b.as_document().cloned())
                .collect();
            return Ok(documents_to_query_result(&docs, None, json_str, start));
        }
    }

    Ok(documents_to_query_result(&[resp], None, json_str, start))
}

async fn exec_show_databases(
    client: &Client,
    sql: &str,
    start: Instant,
) -> Result<QueryResult, String> {
    let dbs = client
        .list_database_names()
        .await
        .map_err(|e| format!("Failed to list databases: {}", e))?;
    let rows: Vec<Vec<JsonValue>> = dbs.into_iter().map(|d| vec![JsonValue::String(d)]).collect();
    let count = rows.len();
    Ok(QueryResult {
        columns: vec![QueryColumn {
            name: "database".to_string(),
            data_type: "string".to_string(),
            is_primary_key: None,
            is_foreign_key: None,
        }],
        rows,
        row_count: count,
        affected_rows: None,
        duration_ms: start.elapsed().as_millis() as u64,
        sql: sql.to_string(),
        has_more: Some(false),
        total_count: Some(count as u64),
    })
}

async fn exec_show_collections(
    db: &Database,
    sql: &str,
    start: Instant,
) -> Result<QueryResult, String> {
    let mut names = db
        .list_collection_names()
        .await
        .map_err(|e| format!("Failed to list collections: {}", e))?;
    names.sort();
    let rows: Vec<Vec<JsonValue>> = names
        .into_iter()
        .map(|c| vec![JsonValue::String(c)])
        .collect();
    let count = rows.len();
    Ok(QueryResult {
        columns: vec![QueryColumn {
            name: "collection".to_string(),
            data_type: "string".to_string(),
            is_primary_key: None,
            is_foreign_key: None,
        }],
        rows,
        row_count: count,
        affected_rows: None,
        duration_ms: start.elapsed().as_millis() as u64,
        sql: sql.to_string(),
        has_more: Some(false),
        total_count: Some(count as u64),
    })
}

async fn exec_describe_collection(
    db: &Database,
    coll_name: &str,
    sql: &str,
    start: Instant,
) -> Result<QueryResult, String> {
    let coll = db.collection::<Document>(coll_name);
    let mut cursor = coll
        .find(doc! {})
        .limit(50)
        .await
        .map_err(|e| format!("Failed to sample collection '{}': {}", coll_name, e))?;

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

    let rows: Vec<Vec<JsonValue>> = fields
        .into_iter()
        .map(|f| {
            let mut types: Vec<String> = field_types
                .get(&f)
                .map(|s| s.iter().cloned().collect())
                .unwrap_or_default();
            types.sort();
            let count = *field_counts.get(&f).unwrap_or(&0);
            let nullable = if f == "_id" || count == total_docs {
                "NO"
            } else {
                "YES"
            };
            vec![
                JsonValue::String(f.clone()),
                JsonValue::String(types.join(" | ")),
                JsonValue::String(nullable.to_string()),
                JsonValue::String(if f == "_id" { "PRI".to_string() } else { String::new() }),
            ]
        })
        .collect();

    let count = rows.len();
    Ok(QueryResult {
        columns: vec![
            QueryColumn {
                name: "Field".to_string(),
                data_type: "string".to_string(),
                is_primary_key: None,
                is_foreign_key: None,
            },
            QueryColumn {
                name: "Type".to_string(),
                data_type: "string".to_string(),
                is_primary_key: None,
                is_foreign_key: None,
            },
            QueryColumn {
                name: "Null".to_string(),
                data_type: "string".to_string(),
                is_primary_key: None,
                is_foreign_key: None,
            },
            QueryColumn {
                name: "Key".to_string(),
                data_type: "string".to_string(),
                is_primary_key: None,
                is_foreign_key: None,
            },
        ],
        rows,
        row_count: count,
        affected_rows: None,
        duration_ms: start.elapsed().as_millis() as u64,
        sql: sql.to_string(),
        has_more: Some(false),
        total_count: Some(count as u64),
    })
}

async fn exec_select_query(
    client: &Client,
    default_db: &Database,
    query: &Query,
    raw_sql: &str,
    start: Instant,
) -> Result<QueryResult, String> {
    let SetExpr::Select(select) = query.body.as_ref() else {
        return Err("Only SELECT queries are supported on MongoDB".to_string());
    };

    // Handle `SELECT 1` or `SELECT 'hello'` without FROM clause
    if select.from.is_empty() {
        let mut cols = Vec::new();
        let mut row = Vec::new();
        for (idx, item) in select.projection.iter().enumerate() {
            match item {
                SelectItem::UnnamedExpr(expr) => {
                    let val = eval_constant_expr(expr)?;
                    cols.push(QueryColumn {
                        name: format!("col_{}", idx + 1),
                        data_type: bson_type_name(&val).to_string(),
                        is_primary_key: None,
                        is_foreign_key: None,
                    });
                    row.push(bson_to_json(&val));
                }
                SelectItem::ExprWithAlias { expr, alias } => {
                    let val = eval_constant_expr(expr)?;
                    cols.push(QueryColumn {
                        name: alias.value.clone(),
                        data_type: bson_type_name(&val).to_string(),
                        is_primary_key: None,
                        is_foreign_key: None,
                    });
                    row.push(bson_to_json(&val));
                }
                _ => {}
            }
        }
        return Ok(QueryResult {
            columns: cols,
            rows: vec![row],
            row_count: 1,
            affected_rows: None,
            duration_ms: start.elapsed().as_millis() as u64,
            sql: raw_sql.to_string(),
            has_more: Some(false),
            total_count: Some(1),
        });
    }

    let first_from = &select.from[0];
    let (target_db_opt, coll_name, base_alias) = match &first_from.relation {
        TableFactor::Table { name, alias, .. } => {
            let (db_opt, coll) = split_db_and_collection(name);
            let alias_name = alias
                .as_ref()
                .map(|a| a.name.value.clone())
                .unwrap_or_else(|| coll.clone());
            (db_opt, coll, alias_name)
        }
        _ => return Err("Subqueries in FROM clause are not yet supported on MongoDB".to_string()),
    };

    let db = match target_db_opt {
        Some(db_name) => client.database(&db_name),
        None => default_db.clone(),
    };
    let coll = db.collection::<Document>(&coll_name);

    let mut pipeline: Vec<Document> = Vec::new();

    // 1. JOINs -> $lookup + $unwind
    let mut join_aliases: HashSet<String> = HashSet::new();
    for join in &first_from.joins {
        let (join_coll, join_alias) = match &join.relation {
            TableFactor::Table { name, alias, .. } => {
                let (_, c) = split_db_and_collection(name);
                let a = alias
                    .as_ref()
                    .map(|al| al.name.value.clone())
                    .unwrap_or_else(|| c.clone());
                (c, a)
            }
            _ => return Err("Only table JOINs are supported on MongoDB".to_string()),
        };
        let (is_left, on_expr) = match &join.join_operator {
            JoinOperator::Inner(JoinConstraint::On(e)) => (false, e),
            JoinOperator::LeftOuter(JoinConstraint::On(e)) => (true, e),
            _ => {
                return Err(
                    "Only INNER JOIN ... ON and LEFT JOIN ... ON are supported on MongoDB"
                        .to_string(),
                )
            }
        };
        let (local_field, foreign_field) =
            extract_join_fields(on_expr, &base_alias, &join_alias)?;
        pipeline.push(doc! {
            "$lookup": {
                "from": &join_coll,
                "localField": local_field,
                "foreignField": foreign_field,
                "as": &join_alias,
            }
        });
        pipeline.push(doc! {
            "$unwind": {
                "path": format!("${}", join_alias),
                "preserveNullAndEmptyArrays": is_left,
            }
        });
        join_aliases.insert(join_alias);
    }

    // 2. WHERE -> $match
    if let Some(selection) = &select.selection {
        let filter = expr_to_mongo_filter_with_alias(selection, &base_alias, &join_aliases)?;
        if !filter.is_empty() {
            pipeline.push(doc! { "$match": filter });
        }
    }

    // 3. Detect if this is an aggregation query (GROUP BY or aggregate functions in SELECT)
    let group_by_exprs: Vec<&Expr> = match &select.group_by {
        GroupByExpr::Expressions(exprs, _) => exprs.iter().collect(),
        GroupByExpr::All(_) => Vec::new(),
    };
    let has_agg = !group_by_exprs.is_empty()
        || select.projection.iter().any(|item| match item {
            SelectItem::UnnamedExpr(e) | SelectItem::ExprWithAlias { expr: e, .. } => {
                is_aggregate_expr(e)
            }
            _ => false,
        });

    let mut requested_columns: Option<Vec<String>> = None;

    if has_agg {
        let mut group_id = Document::new();
        let mut group_stage = Document::new();
        let mut project_stage = Document::new();
        project_stage.insert("_id", 0);

        for expr in &group_by_exprs {
            let field = strip_base_alias(&expr_to_field_name(expr)?, &base_alias, &join_aliases);
            let safe_key = field.replace('.', "__");
            group_id.insert(safe_key, format!("${}", field));
        }

        if group_id.is_empty() {
            group_stage.insert("_id", Bson::Null);
        } else {
            group_stage.insert("_id", Bson::Document(group_id));
        }

        let mut col_names = Vec::new();
        for (idx, item) in select.projection.iter().enumerate() {
            let (expr, alias_opt) = match item {
                SelectItem::UnnamedExpr(e) => (e, None),
                SelectItem::ExprWithAlias { expr: e, alias } => (e, Some(alias.value.clone())),
                _ => continue,
            };

            if let Some((agg_col_name, agg_op)) =
                try_build_agg_accumulator(expr, alias_opt.as_deref(), idx, &base_alias, &join_aliases)?
            {
                group_stage.insert(agg_col_name.clone(), agg_op);
                project_stage.insert(agg_col_name.clone(), 1);
                col_names.push(agg_col_name);
            } else {
                let field = strip_base_alias(&expr_to_field_name(expr)?, &base_alias, &join_aliases);
                let out_name = alias_opt.unwrap_or_else(|| field.clone());
                let safe_key = field.replace('.', "__");
                project_stage.insert(out_name.clone(), format!("$_id.{}", safe_key));
                col_names.push(out_name);
            }
        }

        pipeline.push(doc! { "$group": group_stage });
        pipeline.push(doc! { "$project": project_stage });

        if let Some(having) = &select.having {
            let having_filter = expr_to_mongo_filter(having)?;
            if !having_filter.is_empty() {
                pipeline.push(doc! { "$match": having_filter });
            }
        }

        requested_columns = Some(col_names);
    } else {
        // Non-aggregate projection
        let is_wildcard = select
            .projection
            .iter()
            .any(|p| matches!(p, SelectItem::Wildcard(_) | SelectItem::QualifiedWildcard(_, _)));

        if !is_wildcard {
            let mut proj = Document::new();
            let mut col_names = Vec::new();
            let mut includes_id = false;
            for item in &select.projection {
                match item {
                    SelectItem::UnnamedExpr(e) => {
                        let field =
                            strip_base_alias(&expr_to_field_name(e)?, &base_alias, &join_aliases);
                        if field == "_id" {
                            includes_id = true;
                        }
                        if field.contains('.') {
                            proj.insert(field.clone(), format!("${}", field));
                        } else {
                            proj.insert(field.clone(), 1);
                        }
                        col_names.push(field);
                    }
                    SelectItem::ExprWithAlias { expr: e, alias } => {
                        let field =
                            strip_base_alias(&expr_to_field_name(e)?, &base_alias, &join_aliases);
                        let out = alias.value.clone();
                        if out == "_id" {
                            includes_id = true;
                        }
                        proj.insert(out.clone(), format!("${}", field));
                        col_names.push(out);
                    }
                    _ => {}
                }
            }
            if !includes_id {
                proj.insert("_id", 0);
            }
            if !proj.is_empty() {
                pipeline.push(doc! { "$project": proj });
            }
            requested_columns = Some(col_names);
        }

        // DISTINCT
        if select.distinct.is_some() {
            if let Some(cols) = &requested_columns {
                let mut id_doc = Document::new();
                let mut proj = doc! { "_id": 0 };
                for c in cols {
                    let safe = c.replace('.', "__");
                    id_doc.insert(safe.clone(), format!("${}", c));
                    proj.insert(c.clone(), format!("$_id.{}", safe));
                }
                pipeline.push(doc! { "$group": { "_id": id_doc } });
                pipeline.push(doc! { "$project": proj });
            }
        }
    }

    // 4. ORDER BY -> $sort
    if let Some(order_by) = &query.order_by {
        let mut sort_doc = Document::new();
        for ob in &order_by.exprs {
            let field =
                strip_base_alias(&expr_to_field_name(&ob.expr)?, &base_alias, &join_aliases);
            let dir = if ob.asc == Some(false) { -1 } else { 1 };
            sort_doc.insert(field, dir);
        }
        if !sort_doc.is_empty() {
            pipeline.push(doc! { "$sort": sort_doc });
        }
    }

    // 5. OFFSET -> $skip
    if let Some(offset) = &query.offset {
        if let Ok(Bson::Int32(n)) = eval_constant_expr(&offset.value) {
            if n > 0 {
                pipeline.push(doc! { "$skip": n as i64 });
            }
        } else if let Ok(Bson::Int64(n)) = eval_constant_expr(&offset.value) {
            if n > 0 {
                pipeline.push(doc! { "$skip": n });
            }
        }
    }

    // 6. LIMIT -> $limit (default safety cap 1000 if unspecified)
    let limit_val = if let Some(limit_expr) = &query.limit {
        match eval_constant_expr(limit_expr)? {
            Bson::Int32(n) => n as i64,
            Bson::Int64(n) => n,
            _ => 1000,
        }
    } else {
        1000
    };
    pipeline.push(doc! { "$limit": limit_val });

    let mut cursor = coll
        .aggregate(pipeline)
        .await
        .map_err(|e| format!("MongoDB query failed: {}", e))?;

    let mut docs = Vec::new();
    while let Some(d) = cursor
        .try_next()
        .await
        .map_err(|e| format!("MongoDB cursor error: {}", e))?
    {
        docs.push(d);
    }

    Ok(documents_to_query_result(
        &docs,
        requested_columns.as_deref(),
        raw_sql,
        start,
    ))
}

async fn exec_insert(
    db: &Database,
    insert: &sqlparser::ast::Insert,
    raw_sql: &str,
    start: Instant,
) -> Result<QueryResult, String> {
    let coll_name = object_name_to_collection(&insert.table_name);
    let coll = db.collection::<Document>(&coll_name);

    let columns: Vec<String> = insert.columns.iter().map(|c| c.value.clone()).collect();
    let Some(source) = &insert.source else {
        return Err("INSERT requires VALUES".to_string());
    };
    let SetExpr::Values(values) = source.body.as_ref() else {
        return Err("Only INSERT ... VALUES is supported on MongoDB".to_string());
    };

    let mut docs = Vec::new();
    for row in &values.rows {
        let mut doc = Document::new();
        for (idx, expr) in row.iter().enumerate() {
            let col = columns
                .get(idx)
                .cloned()
                .unwrap_or_else(|| format!("col_{}", idx + 1));
            let val = eval_constant_expr_for_field(expr, col == "_id")?;
            doc.insert(col, val);
        }
        docs.push(doc);
    }

    if docs.is_empty() {
        return Ok(command_ok_result("0 documents inserted".to_string(), 0, raw_sql, start));
    }

    let res = coll
        .insert_many(docs)
        .await
        .map_err(|e| format!("MongoDB INSERT failed: {}", e))?;
    let inserted = res.inserted_ids.len() as u64;
    Ok(command_ok_result(
        format!("Inserted {} document(s) into '{}'", inserted, coll_name),
        inserted,
        raw_sql,
        start,
    ))
}

async fn exec_update(
    db: &Database,
    table: &TableFactor,
    assignments: &[sqlparser::ast::Assignment],
    selection: Option<&Expr>,
    raw_sql: &str,
    start: Instant,
) -> Result<QueryResult, String> {
    let coll_name = match table {
        TableFactor::Table { name, .. } => object_name_to_collection(name),
        _ => return Err("Unsupported UPDATE target".to_string()),
    };
    let coll = db.collection::<Document>(&coll_name);

    let filter = match selection {
        Some(expr) => expr_to_mongo_filter(expr)?,
        None => Document::new(),
    };

    let mut set_doc = Document::new();
    for assign in assignments {
        let field = assign.target.to_string().trim_matches(|c| c == '"' || c == '`').to_string();
        let val = eval_constant_expr_for_field(&assign.value, field == "_id")?;
        set_doc.insert(field, val);
    }

    let res = coll
        .update_many(filter, doc! { "$set": set_doc })
        .await
        .map_err(|e| format!("MongoDB UPDATE failed: {}", e))?;
    Ok(command_ok_result(
        format!(
            "Matched {}, modified {} document(s) in '{}'",
            res.matched_count, res.modified_count, coll_name
        ),
        res.modified_count,
        raw_sql,
        start,
    ))
}

async fn exec_delete(
    db: &Database,
    delete: &sqlparser::ast::Delete,
    raw_sql: &str,
    start: Instant,
) -> Result<QueryResult, String> {
    let tables = match &delete.from {
        sqlparser::ast::FromTable::WithFromKeyword(t) => t,
        sqlparser::ast::FromTable::WithoutKeyword(t) => t,
    };
    let coll_name = match tables.first().map(|t| &t.relation) {
        Some(TableFactor::Table { name, .. }) => object_name_to_collection(name),
        _ => return Err("DELETE requires a target collection".to_string()),
    };
    let coll = db.collection::<Document>(&coll_name);

    let filter = match &delete.selection {
        Some(expr) => expr_to_mongo_filter(expr)?,
        None => Document::new(),
    };

    let res = coll
        .delete_many(filter)
        .await
        .map_err(|e| format!("MongoDB DELETE failed: {}", e))?;
    Ok(command_ok_result(
        format!("Deleted {} document(s) from '{}'", res.deleted_count, coll_name),
        res.deleted_count,
        raw_sql,
        start,
    ))
}

/// Build a `QueryResult` from a slice of BSON documents.
pub fn documents_to_query_result(
    docs: &[Document],
    requested_columns: Option<&[String]>,
    sql: &str,
    start: Instant,
) -> QueryResult {
    let col_names: Vec<String> = if let Some(req) = requested_columns {
        req.to_vec()
    } else {
        let mut seen = HashSet::new();
        let mut ordered = Vec::new();
        // Put _id first if present
        if docs.iter().any(|d| d.contains_key("_id")) {
            seen.insert("_id".to_string());
            ordered.push("_id".to_string());
        }
        for d in docs {
            for k in d.keys() {
                if seen.insert(k.clone()) {
                    ordered.push(k.clone());
                }
            }
        }
        ordered
    };

    // Infer column types from first non-null value
    let columns: Vec<QueryColumn> = col_names
        .iter()
        .map(|name| {
            let dtype = docs
                .iter()
                .find_map(|d| get_nested_bson(d, name))
                .map(bson_type_name)
                .unwrap_or("bson")
                .to_string();
            QueryColumn {
                name: name.clone(),
                data_type: dtype,
                is_primary_key: Some(name == "_id"),
                is_foreign_key: Some(false),
            }
        })
        .collect();

    let rows: Vec<Vec<JsonValue>> = docs
        .iter()
        .map(|d| {
            col_names
                .iter()
                .map(|c| {
                    get_nested_bson(d, c)
                        .map(bson_to_json)
                        .unwrap_or(JsonValue::Null)
                })
                .collect()
        })
        .collect();

    let row_count = rows.len();
    QueryResult {
        columns,
        rows,
        row_count,
        affected_rows: None,
        duration_ms: start.elapsed().as_millis() as u64,
        sql: sql.to_string(),
        has_more: Some(false),
        total_count: Some(row_count as u64),
    }
}

fn get_nested_bson<'a>(doc: &'a Document, path: &str) -> Option<&'a Bson> {
    if let Some(v) = doc.get(path) {
        return Some(v);
    }
    if !path.contains('.') {
        return None;
    }
    let mut current: Option<&Bson> = None;
    for (i, part) in path.split('.').enumerate() {
        if i == 0 {
            current = doc.get(part);
        } else {
            current = match current {
                Some(Bson::Document(d)) => d.get(part),
                _ => return None,
            };
        }
    }
    current
}

fn command_ok_result(msg: String, affected: u64, sql: &str, start: Instant) -> QueryResult {
    QueryResult {
        columns: vec![QueryColumn {
            name: "status".to_string(),
            data_type: "string".to_string(),
            is_primary_key: None,
            is_foreign_key: None,
        }],
        rows: vec![vec![JsonValue::String(msg)]],
        row_count: 1,
        affected_rows: Some(affected),
        duration_ms: start.elapsed().as_millis() as u64,
        sql: sql.to_string(),
        has_more: Some(false),
        total_count: Some(1),
    }
}

fn object_name_to_collection(name: &ObjectName) -> String {
    name.0
        .last()
        .map(|i| i.value.clone())
        .unwrap_or_else(|| name.to_string())
}

fn split_db_and_collection(name: &ObjectName) -> (Option<String>, String) {
    if name.0.len() >= 2 {
        (
            Some(name.0[name.0.len() - 2].value.clone()),
            name.0[name.0.len() - 1].value.clone(),
        )
    } else {
        (None, object_name_to_collection(name))
    }
}

fn expr_to_field_name(expr: &Expr) -> Result<String, String> {
    match expr {
        Expr::Identifier(ident) => Ok(ident.value.clone()),
        Expr::CompoundIdentifier(idents) => Ok(idents
            .iter()
            .map(|i| i.value.as_str())
            .collect::<Vec<_>>()
            .join(".")),
        Expr::Nested(inner) => expr_to_field_name(inner),
        other => Err(format!("Expected field name, got: {}", other)),
    }
}

fn strip_base_alias(field: &str, base_alias: &str, join_aliases: &HashSet<String>) -> String {
    if let Some(rest) = field.strip_prefix(&format!("{}.", base_alias)) {
        return rest.to_string();
    }
    // Keep join alias prefix (e.g. `orders.total`) as-is because $lookup stores under `as: join_alias`
    let _ = join_aliases;
    field.to_string()
}

fn extract_join_fields(
    on_expr: &Expr,
    base_alias: &str,
    join_alias: &str,
) -> Result<(String, String), String> {
    if let Expr::BinaryOp {
        left,
        op: BinaryOperator::Eq,
        right,
    } = on_expr
    {
        let l = expr_to_field_name(left)?;
        let r = expr_to_field_name(right)?;
        let l_is_join = l.starts_with(&format!("{}.", join_alias));
        let r_is_join = r.starts_with(&format!("{}.", join_alias));
        if r_is_join && !l_is_join {
            let local = l
                .strip_prefix(&format!("{}.", base_alias))
                .unwrap_or(&l)
                .to_string();
            let foreign = r
                .strip_prefix(&format!("{}.", join_alias))
                .unwrap_or(&r)
                .to_string();
            return Ok((local, foreign));
        } else if l_is_join && !r_is_join {
            let local = r
                .strip_prefix(&format!("{}.", base_alias))
                .unwrap_or(&r)
                .to_string();
            let foreign = l
                .strip_prefix(&format!("{}.", join_alias))
                .unwrap_or(&l)
                .to_string();
            return Ok((local, foreign));
        }
        return Ok((l, r));
    }
    Err("JOIN ON clause must be an equality expression (e.g. a.id = b.user_id)".to_string())
}

fn is_aggregate_expr(expr: &Expr) -> bool {
    match expr {
        Expr::Function(f) => {
            let name = f.name.to_string().to_uppercase();
            matches!(name.as_str(), "COUNT" | "SUM" | "AVG" | "MIN" | "MAX")
        }
        Expr::Nested(inner) => is_aggregate_expr(inner),
        _ => false,
    }
}

fn try_build_agg_accumulator(
    expr: &Expr,
    alias: Option<&str>,
    idx: usize,
    base_alias: &str,
    join_aliases: &HashSet<String>,
) -> Result<Option<(String, Bson)>, String> {
    let Expr::Function(func) = expr else {
        return Ok(None);
    };
    let name = func.name.to_string().to_uppercase();
    if !matches!(name.as_str(), "COUNT" | "SUM" | "AVG" | "MIN" | "MAX") {
        return Ok(None);
    }

    let out_name = alias
        .map(String::from)
        .unwrap_or_else(|| format!("{}_{}", name.to_lowercase(), idx + 1));

    let arg_field = match &func.args {
        FunctionArguments::List(arg_list) => match arg_list.args.first() {
            Some(FunctionArg::Unnamed(FunctionArgExpr::Wildcard)) => None,
            Some(FunctionArg::Unnamed(FunctionArgExpr::Expr(e))) => {
                Some(strip_base_alias(&expr_to_field_name(e)?, base_alias, join_aliases))
            }
            _ => None,
        },
        _ => None,
    };

    let acc = match name.as_str() {
        "COUNT" => doc! { "$sum": 1 },
        "SUM" => {
            let f = arg_field.ok_or("SUM() requires a field argument")?;
            doc! { "$sum": format!("${}", f) }
        }
        "AVG" => {
            let f = arg_field.ok_or("AVG() requires a field argument")?;
            doc! { "$avg": format!("${}", f) }
        }
        "MIN" => {
            let f = arg_field.ok_or("MIN() requires a field argument")?;
            doc! { "$min": format!("${}", f) }
        }
        "MAX" => {
            let f = arg_field.ok_or("MAX() requires a field argument")?;
            doc! { "$max": format!("${}", f) }
        }
        _ => return Ok(None),
    };

    Ok(Some((out_name, Bson::Document(acc))))
}

pub fn expr_to_mongo_filter(expr: &Expr) -> Result<Document, String> {
    expr_to_mongo_filter_with_alias(expr, "", &HashSet::new())
}

fn expr_to_mongo_filter_with_alias(
    expr: &Expr,
    base_alias: &str,
    join_aliases: &HashSet<String>,
) -> Result<Document, String> {
    match expr {
        Expr::Nested(inner) => expr_to_mongo_filter_with_alias(inner, base_alias, join_aliases),
        Expr::BinaryOp { left, op, right } => match op {
            BinaryOperator::And => {
                let l = expr_to_mongo_filter_with_alias(left, base_alias, join_aliases)?;
                let r = expr_to_mongo_filter_with_alias(right, base_alias, join_aliases)?;
                Ok(doc! { "$and": [l, r] })
            }
            BinaryOperator::Or => {
                let l = expr_to_mongo_filter_with_alias(left, base_alias, join_aliases)?;
                let r = expr_to_mongo_filter_with_alias(right, base_alias, join_aliases)?;
                Ok(doc! { "$or": [l, r] })
            }
            BinaryOperator::Eq
            | BinaryOperator::NotEq
            | BinaryOperator::Lt
            | BinaryOperator::LtEq
            | BinaryOperator::Gt
            | BinaryOperator::GtEq => {
                let raw_field = expr_to_field_name(left)?;
                let field = strip_base_alias(&raw_field, base_alias, join_aliases);
                let val = eval_constant_expr_for_field(right, field == "_id")?;
                let cond = match op {
                    BinaryOperator::Eq => val,
                    BinaryOperator::NotEq => Bson::Document(doc! { "$ne": val }),
                    BinaryOperator::Lt => Bson::Document(doc! { "$lt": val }),
                    BinaryOperator::LtEq => Bson::Document(doc! { "$lte": val }),
                    BinaryOperator::Gt => Bson::Document(doc! { "$gt": val }),
                    BinaryOperator::GtEq => Bson::Document(doc! { "$gte": val }),
                    _ => unreachable!(),
                };
                let mut d = Document::new();
                d.insert(field, cond);
                Ok(d)
            }
            other => Err(format!("Unsupported WHERE operator: {:?}", other)),
        },
        Expr::UnaryOp {
            op: UnaryOperator::Not,
            expr: inner,
        } => {
            let sub = expr_to_mongo_filter_with_alias(inner, base_alias, join_aliases)?;
            Ok(doc! { "$nor": [sub] })
        }
        Expr::IsNull(inner) => {
            let field = strip_base_alias(&expr_to_field_name(inner)?, base_alias, join_aliases);
            let mut d = Document::new();
            d.insert(field, Bson::Null);
            Ok(d)
        }
        Expr::IsNotNull(inner) => {
            let field = strip_base_alias(&expr_to_field_name(inner)?, base_alias, join_aliases);
            let mut d = Document::new();
            d.insert(field, doc! { "$ne": Bson::Null });
            Ok(d)
        }
        Expr::InList {
            expr: inner,
            list,
            negated,
        } => {
            let field = strip_base_alias(&expr_to_field_name(inner)?, base_alias, join_aliases);
            let is_id = field == "_id";
            let mut vals = Vec::new();
            for item in list {
                vals.push(eval_constant_expr_for_field(item, is_id)?);
            }
            let op_key = if *negated { "$nin" } else { "$in" };
            let mut d = Document::new();
            d.insert(field, doc! { op_key: vals });
            Ok(d)
        }
        Expr::Between {
            expr: inner,
            negated,
            low,
            high,
        } => {
            let field = strip_base_alias(&expr_to_field_name(inner)?, base_alias, join_aliases);
            let low_v = eval_constant_expr(low)?;
            let high_v = eval_constant_expr(high)?;
            if *negated {
                Ok(doc! {
                    "$or": [
                        { &field: { "$lt": low_v } },
                        { &field: { "$gt": high_v } },
                    ]
                })
            } else {
                let mut d = Document::new();
                d.insert(field, doc! { "$gte": low_v, "$lte": high_v });
                Ok(d)
            }
        }
        Expr::Like {
            negated,
            expr: inner,
            pattern,
            ..
        } => {
            let field = strip_base_alias(&expr_to_field_name(inner)?, base_alias, join_aliases);
            let pat_str = match eval_constant_expr(pattern)? {
                Bson::String(s) => s,
                other => other.to_string(),
            };
            let regex_str = sql_like_to_regex(&pat_str);
            let mut d = Document::new();
            if *negated {
                d.insert(field, doc! { "$not": { "$regex": regex_str } });
            } else {
                d.insert(field, doc! { "$regex": regex_str });
            }
            Ok(d)
        }
        Expr::ILike {
            negated,
            expr: inner,
            pattern,
            ..
        } => {
            let field = strip_base_alias(&expr_to_field_name(inner)?, base_alias, join_aliases);
            let pat_str = match eval_constant_expr(pattern)? {
                Bson::String(s) => s,
                other => other.to_string(),
            };
            let regex_str = sql_like_to_regex(&pat_str);
            let mut d = Document::new();
            if *negated {
                d.insert(field, doc! { "$not": { "$regex": regex_str, "$options": "i" } });
            } else {
                d.insert(field, doc! { "$regex": regex_str, "$options": "i" });
            }
            Ok(d)
        }
        other => Err(format!("Unsupported WHERE expression: {}", other)),
    }
}

fn sql_like_to_regex(pattern: &str) -> String {
    let mut out = String::from("^");
    for ch in pattern.chars() {
        match ch {
            '%' => out.push_str(".*"),
            '_' => out.push('.'),
            '.' | '+' | '*' | '?' | '^' | '$' | '(' | ')' | '[' | ']' | '{' | '}' | '|' | '\\' => {
                out.push('\\');
                out.push(ch);
            }
            c => out.push(c),
        }
    }
    out.push('$');
    out
}

fn eval_constant_expr(expr: &Expr) -> Result<Bson, String> {
    eval_constant_expr_for_field(expr, false)
}

fn eval_constant_expr_for_field(expr: &Expr, is_id_field: bool) -> Result<Bson, String> {
    match expr {
        Expr::Value(val) => match val {
            SqlValue::Null => Ok(Bson::Null),
            SqlValue::Boolean(b) => Ok(Bson::Boolean(*b)),
            SqlValue::Number(s, _) => {
                if let Ok(i) = s.parse::<i32>() {
                    Ok(Bson::Int32(i))
                } else if let Ok(i) = s.parse::<i64>() {
                    Ok(Bson::Int64(i))
                } else if let Ok(f) = s.parse::<f64>() {
                    Ok(Bson::Double(f))
                } else {
                    Ok(Bson::String(s.clone()))
                }
            }
            SqlValue::SingleQuotedString(s) | SqlValue::DoubleQuotedString(s) => {
                if is_id_field && s.len() == 24 {
                    if let Ok(oid) = ObjectId::parse_str(s) {
                        return Ok(Bson::ObjectId(oid));
                    }
                }
                Ok(Bson::String(s.clone()))
            }
            other => Ok(Bson::String(other.to_string())),
        },
        Expr::UnaryOp {
            op: UnaryOperator::Minus,
            expr: inner,
        } => match eval_constant_expr(inner)? {
            Bson::Int32(i) => Ok(Bson::Int32(-i)),
            Bson::Int64(i) => Ok(Bson::Int64(-i)),
            Bson::Double(f) => Ok(Bson::Double(-f)),
            other => Err(format!("Cannot negate {:?}", other)),
        },
        Expr::Nested(inner) => eval_constant_expr_for_field(inner, is_id_field),
        other => Err(format!("Expected literal value, got: {}", other)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn translates_sql_where_clauses_to_mongo_filters() {
        let f1 = parse_where_clause("status = 'active' AND age >= 21").unwrap();
        assert_eq!(
            f1,
            doc! { "$and": [ { "status": "active" }, { "age": { "$gte": 21 } } ] }
        );

        let f2 = parse_where_clause("city IN ('Hanoi', 'Saigon')").unwrap();
        assert_eq!(f2, doc! { "city": { "$in": ["Hanoi", "Saigon"] } });

        let f3 = parse_where_clause("email ILIKE '%@gmail.com'").unwrap();
        assert_eq!(
            f3,
            doc! { "email": { "$regex": "^.*@gmail\\.com$", "$options": "i" } }
        );

        let f4 = parse_where_clause("price BETWEEN 10 AND 50").unwrap();
        assert_eq!(f4, doc! { "price": { "$gte": 10, "$lte": 50 } });

        let f5 = parse_where_clause("deleted_at IS NULL").unwrap();
        assert_eq!(f5, doc! { "deleted_at": Bson::Null });
    }

    #[test]
    fn parses_json_where_filter_and_order_by() {
        let f = parse_where_clause(r#"{"tier": "gold"}"#).unwrap();
        assert_eq!(f, doc! { "tier": "gold" });

        let s = parse_order_by_clause("created_at DESC, name ASC").unwrap();
        assert_eq!(s, doc! { "created_at": -1, "name": 1 });
    }
}
