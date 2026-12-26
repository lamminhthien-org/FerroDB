-- Case 2: Credit Risk & Loan Delinquency Triage
-- Highlights:
--   1. days_past_due >= 30                 (Delinquent loans)
--   2. credit_score < 620                  (Subprime credit score)
--   3. risk_tier IN ('SUBPRIME', 'DEFAULT') (High-risk loan tiers)
--   4. collateral_status = 'MISSING'       (Unsecured / missing collateral)
--   5. reviewer_comment IS NULL            (Pending underwriter review)
SELECT
    loan_id,
    borrower_name,
    industry,
    principal_usd,
    interest_rate,
    dti_ratio,
    credit_score,
    days_past_due,
    risk_tier,
    collateral_status,
    reviewer_comment
FROM credit_risk_loans
WHERE days_past_due >= 30
   OR credit_score < 620
   OR risk_tier IN ('SUBPRIME', 'DEFAULT')
   OR collateral_status = 'MISSING'
   OR reviewer_comment IS NULL
ORDER BY days_past_due DESC, principal_usd DESC;
