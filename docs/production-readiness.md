# Ruono Farms production readiness

Baseline reviewed December 2, 2026 against main at `29c1391`, the live GitHub Pages storefront and the linked Supabase project. The scope below follows the consolidated production brief.

| Area | Evidence and current status | Work and release verification |
| --- | --- | --- |
| Storefront | Home, Shop, Specials, Cart, Account and Checkout responded with HTTP 200. The live catalogue returned 89 products. Local tests cover exact pricing, variants, stock and fulfilment charges. | Verify search, filters, previews, quantity changes, wishlist, bulk enquiries and destination separation on mobile and desktop. Live catalogue reports checkout disabled. Verify controlled pickup and delivery journeys before activation. |
| Ruono Specials | Local tests cover configured hampers, custom composition, exact totals, component stock, capacity, weight and cancellation restoration. | Verify live admin configuration, approved imagery, packaging, gift details, corporate/festive/family/seasonal collections and concurrent stock deductions. |
| Customer accounts | Profile, recovery and new-order ownership code exists. Edge handler regression verifies the authenticated ID scopes order history. | Run live registration, email verification, reset, session expiry, autofill, guest checkout, cross-account isolation and persisted wishlist tests with controlled accounts. Do not attach historical guest orders by contact details. |
| POS | Live schema includes atomic POS recording, payment method and audit records. PR #29 fixes receipt replay during concurrent stock consumption and adds a regression. | Verify deployed POS replay against test stock. Complete payment verification, barcode-ready workflow, authorized void/refund, and sales reconciliation and period reports. |
| Inventory and suppliers | Supplier registration, editing, deactivation, filtered recent purchase history and supplier selection are implemented for owners and developer admins. Production database rollback checks covered registration replay, linked unknown-cost purchases and stock adjustment replay. | Verify the signed-in browser workflow. Complete stock-loss adjustments, alerts and reconciliation. Implement weighted-average costs and immutable COGS snapshots. New purchases preserve unknown costs as null. Older unlinked stock movements lack purchase records. |
| Accounting | Existing period report separates recorded physical sales, online order value and expenses. Verified online receipts and profit are unavailable. | Implement verified receipts, refunds, discounts, fees, expense allocation, inventory valuation, cash-flow reconciliation and exact profit reporting. Verify accounting against controlled transactions before distribution. |
| Investors and strategic partners | Draft agreement schema, read-only admin register and beneficiary agreement view exist. | Complete drafts, approval and independent beneficiary verification, versions, eligibility, caps, earnings ledger, reversals, payout records and private dashboard/statements. Agree and approve the basis, rates and eligibility before activation. The founder strategic agreement remains unapproved. |
| Promotions | Festive presentation exists. | Implement backend eligibility, fixed/percentage/free-delivery promotions, order and per-customer limits, combination rules and atomic reservation/redemption/reversal. |
| Access control | Live application tables inspected have RLS enabled. Restricted roles and audit records exist. Edge tests cover scoped customer order responses. | Verify the roles with distinct test identities, including staff restrictions, cross-beneficiary isolation and restricted owner/developer operations. |
| CMS and interface | Catalogue editor, media library, CMS, public business settings and separate storefront pages exist. | Verify image validation/optimization, metadata, permitted edits and complete branding controls. Review all storefront and dashboard workflows for accessibility, performance and mobile usability. |
| Security and recovery | Revoked anonymous and authenticated execute permissions on the RLS event-trigger function. Verified both privileges are false and the trigger is enabled. | Review auth settings, including the remaining compromised-password protection advisory, session permissions, rate limits, secrets, backup/restore and applicable privacy obligations. |
| Regression and deployment | Local suite passed 18 tests after adding supplier access and unknown-cost purchase coverage. PR #29 expanded CI from hamper-only to the complete Node suite. GitHub Actions run 46910829438 passed. Baseline Pages checks were read-only. Twenty-two previously applied migrations were recovered into Git, and the security migration is included. | Replay migrations on disposable Supabase, verify database concurrency and run controlled browser journeys. The live database received the privilege migration. PR #29 merged as c38d078. PR #30 merged as ac14d78, and Edge function version 20 is active. GitHub Actions run 46912290114 passed. Post-deploy smoke checks returned catalogue HTTP 200 with 89 products and checkout disabled, and HTTP 401 for unauthenticated order history and management requests. Supplier and acquisition endpoints also returned HTTP 401 without a session. The GitHub Pages supplier script returned HTTP 404 after merge, so frontend publication remains unverified. |

## Release blockers

- Live checkout is disabled. Rehearse controlled guest/authenticated checkout, fulfilment, stock restoration and receipt verification before enabling it.
- Verified payments, historical COGS, expense allocation and refund reconciliation must be in place before any earnings can become payable.
- Agreement activation requires approved terms and authorized business approval. Payouts require their own approval and reconciliation.
- A clean migration replay and controlled role-based browser tests are pending. No production test orders, financial entries or agreements were created.
- The new privilege migration is conditional so it can replay on installations without the managed event trigger.

## Liquid Glass interface batch

- Shared storefront glass styling: 07c3be9; management styling: 18a5772.
- Nine stylesheet references refreshed through 5fcec07.
- Service worker scope and asset fallback corrected in a73faed; product cards, festive marketplace and hamper controls refined in 8eef95e.
- Browser rendering, accessibility, offline cache behaviour and signed-in supplier workflow still require controlled verification. No claim of completed visual acceptance.
- Financial dependencies and checkout gates remain unchanged.

## Inventory costing foundation

- Applied live migration 20261202161239_inventory_weighted_cost_foundation and persisted it in commit 4cf424e. Private valuation table tracks quantities and weighted unit costs at 12 decimal places. Catalogue stock changes synchronize balances; acquisitions update cost under the existing catalogue transaction lock. Existing historical balances are not backfilled; unknown costs remain null. Uncosted increases, including cancellation restoration, conservatively invalidate valuation. This is not yet a complete COGS engine.
- Live SQL checks passed for weighted mean, unknown starting cost, empty-stock acquisition, unknown acquisition cost and explicitly documented zero cost. RLS enabled; anonymous read and authenticated update denied; service update allowed; stock-sync trigger enabled.
- Pending: rollback transaction tests of acquisition and replay, sale cost snapshots, reservation restoration using original costs, authorized valuation reporting, concurrency and migration replay tests, advisor review. Do not calculate or distribute profit until payment/refund/fee reconciliation and cost completeness are verified. Checkout gate unchanged.

## Historical sale and reservation costing

- Live migration 20261202161626, commit 1853a8d: private append-only sale cost lines keyed by channel, transaction and SKU. POS and online reservation RPCs capture actual catalogue quantity decreases and matching pre-transaction weighted unit costs before stock mutation; existing replay/revision checks preserved. Unknown and legacy costs remain unknown. Online reservation costs are not recognized COGS until fulfilment and payment reconciliation rules are verified.
- Rollback SQL test passed: two SKU lines, original cost survives subsequent valuation change, unknown remains null, anonymous read and authenticated insert denied, service update/delete denied. No production sale created. Full RPC replay/concurrency and cancellation restoration remain pending; missing snapshots and orders without inventory movements must not be treated as zero cost. No profit or payout activation.

## Cancellation valuation restoration

- Migration 20261202162646, commit b30316f: validates cancellation stock deltas against the original reservation; restores weighted cost using matching immutable reservation snapshots, leaving unknown costs null. Cancellation of already cancelled or fulfilled orders is rejected at the database boundary.
- Rolled-back live SQL integration test passed: reserved two units at 1000 kobo, remaining eight units valued at 2000 kobo, cancellation restored ten units at 1800 kobo. Repeated cancellation rejected and historical snapshot unchanged. No test transaction retained.
- Pending: legacy/unknown cost cancellation integration test, concurrent operation testing, valuation dashboard, payment/fee/refund reconciliation, migration replay and browser testing. Checkout remains gated; reservation cost is not recognized profit. Supabase changelog markdown could not be retrieved; database function security guidance was reviewed.

## Owner inventory valuation dashboard

- Database report migration committed c6d21f5. Authenticated commerce API route committed 4cf4081 and Edge Function v22 deployed. UI committed a5ffe39, role navigation 2e50d94 and entrypoint 3007bec.
- Live owner report returned 269 variants, all uncounted, complete value null. Non-admin actor and direct anonymous/authenticated RPC execution denied in SQL checks. Known value is partial only. No invented costs or counts. Available stock excludes reserved stock.
- Browser acceptance, endpoint authenticated integration and latest Pages deployment verification pending. Physical inventory count and documented acquisition costs are business-data prerequisites; do not infer zero valuation from missing data.

## Consolidated finance and draft administration batch

- Payment migration c9ae737 adds append-only owner-attested receipt/refund events, evidence uniqueness, transaction locks, idempotent recording, receipt/refund caps, optional unknown fees and per-transaction and period reconciliation. API e0ac55a and payment workspace c98d0ff; period report 4ad18f2. Refund records do not initiate payment or restore stock. Receipts are manual attestations, not provider or bank verification. Receipts before transaction creation are conservatively rejected; historical/imported payments need a reviewed exception workflow. No automatic fee correction or reversal workflow yet. Profit remains null.
- Draft administration migration d6f3d94, API 1c88c73, UI 3c09a84. Confirmed-account lookup restricted to service role in private schema with admin actor check, draft-only state, unique references, replay checks and audited withdrawal. No agreement activation or payout rights. Edge function v26 active.
- Live rollback tests passed for receipt and refund limits, duplicate evidence, unknown fees, replay, access controls, draft creation, conflicting terms, unauthorized lookup and withdrawal. No retained payment events or draft agreements created by testing. Added three Edge regressions in 7401063; Commerce run 46928072447 passed. Pages run 46927919216 succeeded for frontend commit 3edff72. Reporting fallback now fails closed at 4579793; latest deployment for this change pending verification. Security advisors show ten intentional RLS-without-policy informational findings and existing leaked-password warning.
- Remaining: direct expense allocation, complete payment evidence reconciliation (including bank settlement and corrections), fulfilment-aware revenue and COGS recognition, approved profit basis, earnings/reversal ledger, payout authorization and reconciliation, plus controlled signed-in browser tests. Do not activate checkout, agreements or payouts. Existing 269 uncounted inventory variants require business-provided quantities/costs. Changelog review not completed for this batch.

## Farmers Market and gifting studio batch

- Three fresh produce categories registered in catalogue migration a2dab54; existing 89 products preserved. Fresh produce page is independent, with existing catalogue and cart. Actual fruit/vegetable SKUs, prices, imagery and stock require business data.
- Custom request notepad, secure quotation and acceptance workflow, owner inbox, delivery status and token-protected customer review implemented. Initial email design superseded by WhatsApp migration 939c255 and Edge Function v30 (48844cc); email no longer required or queued. Customer and owner explicitly tap Send in WhatsApp; no automatic message delivery is claimed. No real test messages sent. Quote costs and delivery total are manual; acceptance required before preparation. No payment or sales accounting is triggered by a market request.
- Rolled-back database test passed WhatsApp-only submission, replay, quotation, no email queue, token isolation, acceptance, fulfilment gating and RLS. Two rejected migration attempts made no changes; corrected migration succeeded. Browser acceptance still pending.
- Farmers Market included directly in static desktop/mobile nav on all nine pages with shared header, versioned assets and full desktop label. Gifting studio quote builder redesigned 89056b2, CSS e8f0c68, entrypoint e7b3fac; live quantities, preview, search, preferred basket/packaging from catalogue, budget and mobile review. Transactional hamper interface styling improved, original validation preserved. No fabricated basket sizes/prices. Latest Pages and regression deployment verification and visual checks pending.

## Market release and inventory operations

- Fixed residual email access in WhatsApp submission at 404faf3; Edge v32 deployed, regression 46931300713 passed. Market contact timeout and hamper quick review corrections published with 934060d; regression 46931385658 and Pages run 46931383771 passed. Browser acceptance remains pending.
- Stock loss migration cd7937f, API 178c00e (Edge v34), management workspace 4db4fef and low/out-of-stock dashboard filters 8a17807. Owner/developer-admin-only recording; catalogue lock, replay protection, revision checks, immutable evidence and cost snapshot. Loss costs are separate from sale COGS and profit is still gated. Low-stock default is 1–5 packs, not a configurable reorder threshold or external notification.
- Rolled-back live SQL test passed known/unknown cost, replay, stock balance, over-deduction and role/privilege checks. No test loss retained. New API regression added; latest CI/Pages and authenticated UI acceptance pending. Changelog index inaccessible in this session. Real inventory counts and costs remain required.

## Staff administration and dispatch controls

- Stock-loss batch deployment and regression verified at a412801: Pages 46932600982, commerce 46932602093.
- Staff administration and audited dispatch migration 8567450; authenticated API 8bf1ee4 deployed Edge v36; management workspace 0a11da1, integration 6733e32, entrypoint 842f8e9. Owners/developer admins can grant operations-only access to confirmed existing accounts and suspend/reactivate staff. Owner and developer admin roles are protected. No new accounts created or real staff permissions changed during testing.
- Dispatch transitions recorded with actor and evidence; requires full owner-attested recorded receipts net of refunds before marking fulfilled. Cancellation restores stock via existing function, but does not issue a refund. Global database transition/payment safeguard 810026d also covers legacy routes; legacy route still lacks actor-specific audit and needs retirement or migration. No real order or payment created. Rolled-back tests passed staff toggle, protected roles, unauthorized access, dispatch progression, unpaid rejection across routes, paid fulfilment, audit and invalid reversal.
- API regression coverage added. Latest deployment, authenticated browser acceptance, independent provider reconciliation, legacy access retirement, dispatch assignment and delivery proof remain pending. Changelog index review not completed. Checkout, agreement activation and earnings remain gated.
