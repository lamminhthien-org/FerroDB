-- Case 3: AML / Fraud & High-Value Transaction Monitoring
-- Highlights:
--   1. amount_usd >= 75000                         (High-value wire/bridge)
--   2. risk_score BETWEEN 70 AND 100               (High AML risk score)
--   3. compliance_status IN ('FLAGGED', 'BLOCKED') (Compliance escalation)
--   4. txn_type = 'CRYPTO_BRIDGE'                  (Digital asset corridor)
--   5. alert_reason IS NOT NULL                    (Triggered AML rule)
SELECT
    txn_id,
    account_id,
    counterparty,
    country,
    txn_type,
    amount_usd,
    risk_score,
    compliance_status,
    alert_reason,
    txn_date
FROM financial_transactions
WHERE amount_usd >= 75000
   OR risk_score BETWEEN 70 AND 100
   OR compliance_status IN ('FLAGGED', 'BLOCKED')
   OR txn_type = 'CRYPTO_BRIDGE'
   OR alert_reason IS NOT NULL
ORDER BY risk_score DESC, amount_usd DESC;
