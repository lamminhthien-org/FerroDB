#!/usr/bin/env python3
"""Generate examples/financial-analysis/financial_analytics.db from seed_financial_data.sql."""

import os
import sqlite3

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
SQL_PATH = os.path.join(BASE_DIR, "seed_financial_data.sql")
DB_PATH = os.path.join(BASE_DIR, "financial_analytics.db")


def main() -> None:
    if os.path.exists(DB_PATH):
        os.remove(DB_PATH)

    with open(SQL_PATH, "r", encoding="utf-8") as f:
        sql_script = f.read()

    conn = sqlite3.connect(DB_PATH)
    try:
        conn.executescript(sql_script)
        conn.commit()
        cur = conn.cursor()
        for table in (
            "equity_portfolio",
            "credit_risk_loans",
            "financial_transactions",
            "quarterly_financials",
        ):
            cur.execute(f"SELECT COUNT(*) FROM {table}")
            count = cur.fetchone()[0]
            print(f"  {table}: {count} rows")
    finally:
        conn.close()

    print(f"Created SQLite database: {DB_PATH}")


if __name__ == "__main__":
    main()
