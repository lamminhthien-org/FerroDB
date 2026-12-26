-- Case 1: Equity Portfolio Alpha & Risk Screening
-- Highlights:
--   1. pnl_pct >= 15              (Strong winners)
--   2. pnl_pct <= -10             (Deep drawdowns)
--   3. risk_rating IN ('HIGH', 'CRITICAL') (Elevated risk exposure)
--   4. analyst_signal = 'STRONG_BUY'       (High-conviction ideas)
--   5. audit_note IS NOT NULL              (Positions with analyst remarks)
SELECT
    ticker,
    company_name,
    sector,
    region,
    market_value,
    unrealized_pnl,
    pnl_pct,
    pe_ratio,
    risk_rating,
    analyst_signal,
    audit_note
FROM equity_portfolio
WHERE pnl_pct >= 15
   OR pnl_pct <= -10
   OR risk_rating IN ('HIGH', 'CRITICAL')
   OR analyst_signal = 'STRONG_BUY'
   OR audit_note IS NOT NULL
ORDER BY pnl_pct DESC;
