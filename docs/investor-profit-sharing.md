# Investor and strategic partner profit sharing

Status: proposed implementation specification; not an active financial agreement.

## Agreement model
Support capital investors and service-based strategic partners separately. Store verified beneficiary identity, agreement type, capital amount (if applicable), currency NGN, percentage in integer basis points, eligible sales channels/products, approved profit basis, effective dates, payout cadence, approval record and agreement version. No automatic percentage based on capital until approved terms exist. Profit sharing is not equity ownership by default.

## Accounting dependencies
Require verified payment, completed fulfillment, historical cost-of-goods snapshots, discounts, refunds and approved direct expense allocation before accrual. Unknown costs block accrual rather than assuming zero. Positive eligible profit only unless a signed agreement specifies another lawful treatment. Define whether overhead, taxes and prior losses are included before activation. Never use revenue as profit. No retroactive application without explicit approved agreement. Cap overlapping allocations at 100% of the same profit pool; validate transactionally.

## Ledger
Append-only accrual and reversal entries, idempotent by sale and agreement version; integer kobo arithmetic with deterministic rounding. Preserve historical rates. Refunds and cancellations reverse original accruals proportionally using original cost basis; prevent double reversals. Distinguish provisional, approved, payable, paid and reversed. Payout records include reference, approval, amount and reconciliation; no automated money movement initially.

## Access
Owner and super_admin manage agreements, approval and reporting. Beneficiary role reads only own agreements, contributions, eligible earnings and payouts. Operations staff cannot see confidential investor rates, costs or earnings. Server-side authorization, RLS, audit trail and separation from customer profile permissions required.

## Release gates
Costed inventory, historical COGS, payment reconciliation, expense allocation, agreement approval, ledger reconciliation, cross-beneficiary isolation, concurrent allocation limits, rounding, refunds and payout tests. No fabricated earnings or historical balances. Legal/accounting review of investment terms before public solicitation or activation.
