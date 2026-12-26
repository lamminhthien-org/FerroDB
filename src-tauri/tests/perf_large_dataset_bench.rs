use ferrolensdb_lib::db::sqlite::SqliteAdapter;
use ferrolensdb_lib::db::DatabaseAdapter;
use ferrolensdb_lib::models::{ConnectionConfig, DbEngine};
use rusqlite::Connection;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

fn create_temp_db_path() -> PathBuf {
    let mut p = std::env::temp_dir();
    p.push(format!(
        "ferrolensdb_perf_bench_{}.sqlite",
        uuid::Uuid::new_v4()
    ));
    p
}

fn populate_test_db(db_path: &PathBuf, total_rows: usize) {
    let start = Instant::now();
    let mut conn = Connection::open(db_path).expect("failed to open temp sqlite db");
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA synchronous = OFF;
         PRAGMA temp_store = MEMORY;
         CREATE TABLE perf_records (
             id INTEGER PRIMARY KEY,
             uuid TEXT NOT NULL,
             name TEXT NOT NULL,
             email TEXT NOT NULL,
             status TEXT NOT NULL,
             amount REAL NOT NULL,
             created_at TEXT NOT NULL,
             payload_json TEXT NOT NULL,
             notes TEXT NOT NULL,
             score INTEGER NOT NULL
         );",
    )
    .expect("failed to create table");

    let statuses = ["active", "pending", "archived", "flagged", "completed"];
    let notes_base = "Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip.";

    let tx = conn.transaction().expect("failed to start transaction");
    {
        let mut stmt = tx
            .prepare_cached(
                "INSERT INTO perf_records (id, uuid, name, email, status, amount, created_at, payload_json, notes, score)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            )
            .expect("failed to prepare insert");

        for i in 1..=total_rows {
            let uuid_str = format!("00000000-0000-4000-8000-{:012x}", i);
            let name = format!("User Account {:06}", i);
            let email = format!("user{:06}@example-corp.test", i);
            let status = statuses[i % statuses.len()];
            let amount = (i as f64) * 1.37 + 10.0;
            let created_at = format!(
                "2025-{:02}-{:02}T{:02}:{:02}:{:02}Z",
                (i % 12) + 1,
                (i % 28) + 1,
                i % 24,
                i % 60,
                i % 60
            );
            let payload_json = format!(
                r#"{{"tier":"{}","region":"us-east-{}","flags":["a","b"],"seq":{}}}"#,
                status,
                (i % 4) + 1,
                i
            );
            let notes = format!("Row #{:06} - {}", i, notes_base);
            let score = (i % 1000) as i64;

            stmt.execute(rusqlite::params![
                i as i64,
                uuid_str,
                name,
                email,
                status,
                amount,
                created_at,
                payload_json,
                notes,
                score
            ])
            .expect("failed to insert row");
        }
    }
    tx.commit().expect("failed to commit transaction");

    let db_size_mb = std::fs::metadata(db_path)
        .map(|m| m.len() as f64 / (1024.0 * 1024.0))
        .unwrap_or(0.0);
    println!(
        "[SETUP] Populated {} rows in {:.2} ms (DB file size: {:.2} MB)",
        total_rows,
        start.elapsed().as_secs_f64() * 1000.0,
        db_size_mb
    );
}

fn make_sqlite_config(db_path: &PathBuf) -> ConnectionConfig {
    ConnectionConfig {
        id: "perf-bench-sqlite".to_string(),
        name: "Perf Bench SQLite".to_string(),
        folder: "Bench".to_string(),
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

struct HeartbeatStats {
    ticks: usize,
    max_jitter_ms: f64,
    avg_jitter_ms: f64,
    ticks_over_20ms: usize,
}

async fn run_with_heartbeat<F, Fut>(label: &str, work: F) -> HeartbeatStats
where
    F: FnOnce() -> Fut,
    Fut: std::future::Future<Output = ()>,
{
    let done = Arc::new(AtomicBool::new(false));
    let done_clone = done.clone();

    let hb_handle = tokio::spawn(async move {
        let interval = Duration::from_millis(10);
        let mut ticks = 0usize;
        let mut max_jitter_ms = 0.0f64;
        let mut sum_jitter_ms = 0.0f64;
        let mut ticks_over_20ms = 0usize;

        while !done_clone.load(Ordering::Relaxed) {
            let t0 = Instant::now();
            tokio::time::sleep(interval).await;
            let elapsed_ms = t0.elapsed().as_secs_f64() * 1000.0;
            let jitter_ms = (elapsed_ms - 10.0).max(0.0);
            ticks += 1;
            if jitter_ms > max_jitter_ms {
                max_jitter_ms = jitter_ms;
            }
            sum_jitter_ms += jitter_ms;
            if jitter_ms > 20.0 {
                ticks_over_20ms += 1;
            }
        }

        HeartbeatStats {
            ticks,
            max_jitter_ms,
            avg_jitter_ms: if ticks > 0 {
                sum_jitter_ms / (ticks as f64)
            } else {
                0.0
            },
            ticks_over_20ms,
        }
    });

    // Give heartbeat a moment to start ticking
    tokio::time::sleep(Duration::from_millis(25)).await;
    let work_start = Instant::now();
    work().await;
    let work_ms = work_start.elapsed().as_secs_f64() * 1000.0;

    // Let one more tick settle
    tokio::time::sleep(Duration::from_millis(25)).await;
    done.store(true, Ordering::Relaxed);
    let stats = hb_handle.await.expect("heartbeat task panicked");

    println!(
        "[STARVATION: {}] work_time={:.2} ms | ticks={} | max_jitter={:.2} ms | avg_jitter={:.2} ms | ticks_over_20ms={}",
        label,
        work_ms,
        stats.ticks,
        stats.max_jitter_ms,
        stats.avg_jitter_ms,
        stats.ticks_over_20ms
    );
    stats
}

#[test]
fn perf_large_dataset_benchmark() {
    let db_path = create_temp_db_path();
    populate_test_db(&db_path, 100_000);

    // Simulate constrained 2-core Intel MacBook Air (2 Tokio worker threads)
    let rt = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .enable_all()
        .build()
        .expect("failed to build 2-worker tokio runtime");

    rt.block_on(async {
        let config = make_sqlite_config(&db_path);
        let adapter = Arc::new(
            SqliteAdapter::connect(&config)
                .await
                .expect("failed to connect SqliteAdapter"),
        );

        println!("\n=== 1. execute_sql + IPC JSON Serialization Benchmarks ===");
        for &limit in &[10_000usize, 50_000usize, 100_000usize] {
            let sql = if limit == 100_000 {
                "SELECT * FROM perf_records".to_string()
            } else {
                format!("SELECT * FROM perf_records LIMIT {}", limit)
            };

            let t0 = Instant::now();
            let result = adapter
                .execute_sql(&sql)
                .await
                .expect("execute_sql failed");
            let query_wall_ms = t0.elapsed().as_secs_f64() * 1000.0;
            let expected_rows = limit.min(10_000);
            assert_eq!(result.row_count, expected_rows);
            if limit > 10_000 {
                assert_eq!(result.has_more, Some(true));
            }

            let t1 = Instant::now();
            let json_str = serde_json::to_string(&result).expect("serde_json::to_string failed");
            let serialize_ms = t1.elapsed().as_secs_f64() * 1000.0;
            let json_bytes = json_str.len();
            let json_mb = json_bytes as f64 / (1024.0 * 1024.0);

            println!(
                "[execute_sql req={:>6} -> cap={:>5} rows] db+map_wall={:>7.2} ms (reported={} ms) | serde_json={:>7.2} ms | total={:>7.2} ms | payload={:.2} MB | has_more={:?}",
                limit,
                result.row_count,
                query_wall_ms,
                result.duration_ms,
                serialize_ms,
                query_wall_ms + serialize_ms,
                json_mb,
                result.has_more
            );
            drop(json_str);
            drop(result);
        }

        println!("\n=== 2. Tokio 2-Worker Runtime Starvation Benchmarks (10ms heartbeat) ===");

        // 2a: Heavy execute_sql alone (uses spawn_blocking internally)
        let adapter_a = adapter.clone();
        run_with_heartbeat("1x execute_sql(100k rows) via spawn_blocking", || async move {
            let res = adapter_a
                .execute_sql("SELECT * FROM perf_records")
                .await
                .expect("execute_sql failed");
            assert_eq!(res.row_count, 10_000);
            assert_eq!(res.has_more, Some(true));
        })
        .await;

        // 2b: Heavy execute_sql + inline serde_json::to_string on Tokio worker (Tauri IPC return path)
        let adapter_b = adapter.clone();
        run_with_heartbeat("1x execute_sql(100k) + inline serde_json on worker", || async move {
            let res = adapter_b
                .execute_sql("SELECT * FROM perf_records")
                .await
                .expect("execute_sql failed");
            let json_str = serde_json::to_string(&res).expect("serialize failed");
            assert!(!json_str.is_empty());
        })
        .await;

        // 2c: 2x concurrent inline serde_json::to_string(100k rows) saturating BOTH Tokio workers
        let res_for_2c = Arc::new(
            adapter
                .execute_sql("SELECT * FROM perf_records")
                .await
                .expect("execute_sql failed"),
        );
        run_with_heartbeat("2x concurrent inline serde_json(100k) on 2 workers", || async move {
            let r1 = res_for_2c.clone();
            let r2 = res_for_2c.clone();
            let h1 = tokio::spawn(async move {
                let s = serde_json::to_string(&*r1).expect("serialize failed");
                s.len()
            });
            let h2 = tokio::spawn(async move {
                let s = serde_json::to_string(&*r2).expect("serialize failed");
                s.len()
            });
            let (l1, l2) = tokio::join!(h1, h2);
            assert!(l1.unwrap() > 0 && l2.unwrap() > 0);
        })
        .await;

        println!("\n=== 3. query_table_data Pagination Benchmarks ===");
        let pages: &[(&str, i64, i64)] = &[
            ("page 1 (limit=100, offset=0, includes COUNT(*))", 100, 0),
            ("page 101 (limit=100, offset=10_000)", 100, 10_000),
            ("deep page (limit=100, offset=99_000)", 100, 99_000),
            ("large page 1 (limit=1000, offset=0, includes COUNT(*))", 1000, 0),
            ("large deep page (limit=1000, offset=90_000)", 1000, 90_000),
        ];

        for &(desc, limit, offset) in pages {
            let t0 = Instant::now();
            let res = adapter
                .query_table_data("perf_records", None, None, limit, offset)
                .await
                .expect("query_table_data failed");
            let wall_ms = t0.elapsed().as_secs_f64() * 1000.0;

            let t1 = Instant::now();
            let json_str = serde_json::to_string(&res).expect("serialize failed");
            let ser_ms = t1.elapsed().as_secs_f64() * 1000.0;
            let kb = json_str.len() as f64 / 1024.0;

            println!(
                "[query_table_data {:<54}] wall={:>6.2} ms (reported={} ms) | ser={:>5.2} ms | rows={} | total={:?} | has_more={:?} | payload={:.1} KB",
                desc,
                wall_ms,
                res.duration_ms,
                ser_ms,
                res.row_count,
                res.total_count,
                res.has_more,
                kb
            );
        }
    });

    // Clean up temporary SQLite files
    let _ = std::fs::remove_file(&db_path);
    let _ = std::fs::remove_file(format!("{}-wal", db_path.display()));
    let _ = std::fs::remove_file(format!("{}-shm", db_path.display()));
}
