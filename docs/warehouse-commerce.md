# Warehouse trading, costing and settlements

This guide documents the trading extension of the `demo_typeser` Warehouse configuration: seven dedicated document classes placed under **Warehouse → Documents**, moving-average inventory costing, sales and gross profit, expense write-offs, counterparty settlements, financial reports, backdated-change protection, and local schema setup.

For a kitchen that turns ingredients into finished dishes, compare [recipe costing and returns in TypeSer Restaurant](application-examples.md#follow-a-restaurant-order). It posts production costs separately from sales.

## Double-entry accounting

Open **Home** in the Warehouse workspace. The January 31, 2025 balance sheet uses the same journal as the financial reports. The example uses USD, accrual accounting, perpetual inventory and a calendar year.

1. Open **Finance → General Journal** and find invoice `SI-NTH000001`. One sale creates two entries. It debits Accounts receivable and credits Sales revenue for $160. It also debits Cost of goods sold and credits Merchandise inventory for $80.
2. In **Finance → Income Statement**, the two January invoices together have $300 of revenue and $164 of cost of goods sold. Inventory shortages, samples and supplies reduce gross profit of $136 to net income of $90.
3. Open **Finance → Balance Sheet**. Double-click an amount and choose **View ledger entries**. In **General Ledger**, double-click a transaction and choose **Open value** to inspect the source document. **Chart of Accounts** lists the account numbers and names.
4. In **Finance → Trial Balance**, compare opening, activity and closing debits and credits. In **Account Reconciliation**, switch to the document variant to locate any difference between ledger and register movements.

| Assets at January 31 | USD | Liabilities and owner's equity | USD |
| --- | ---: | --- | ---: |
| Cash | 4,200.00 | Accounts payable | 760.00 |
| Accounts receivable | 100.00 | Owner contributions | 5,000.00 |
| Merchandise inventory | 1,550.00 | Net income for the year to date | 90.00 |
| **Total assets** | **5,850.00** | **Total liabilities and owner's equity** | **5,850.00** |

The unmodified sample has 14 journal entries from 10 documents. Debits and credits each total $8,670 for January. Each side of the closing trial balance is $6,060. The $200 warehouse transfer debits inventory at South and credits inventory at North. It changes the location of the goods and leaves total inventory unchanged.

The [report schemas](../solutions.demo/demo_typeser/reports) use the Data Composition System (SKD). **Warehouse → Inventory Activity** shows quantities and costs by location and item. **Finance → Receivables and Payables**, **Sales Margin** and **Inventory Expenses** read the operational registers. The original list reports remain available for comparison. Reconciliation checks inventory, receivables, payables, sales, cost of goods sold and inventory expenses separately for each document. For a company-wide comparison, use an account with financial access to all warehouses and counterparties. A transfer pair requires access to both warehouses.

The [posting procedure and reporting views](../solutions.demo/demo_typeser/triggers/demo_stock_rules-on_configuration_pre_policies.sql) read the actual posted costs. Reposting replaces the entries of that document. Unposting removes them. A physical count posts only its variance. Minimum stock levels set replenishment thresholds and create no journal entries. The balance sheet groups prior years' profit into retained earnings. The example omits tax calculations, payroll and year-end closing entries.

For an existing installation, [check the PostgreSQL accounting upgrade](operations.md#add-accounting-register-support) before publishing. The [initializer](../solutions.demo/demo_typeser/triggers/demo_stock_initialize-on_configuration_saved.sql) creates missing journal sets for previously posted documents once, using their existing register amounts. It adds one $5,000 owner deposit. Extra transactions and edits can change the sample totals.

## Find an item

In **Items (SKUs)**, search **Item name** for `oats` or `Rolled oats`. To search by number, select **SKU code** and enter `101`. In a document line, type a word from the name or the SKU code into **SKU** and select the matching item. Use **Show all** to check the catalog before creating a new item.

## Architectural choices and document mapping

The document and account links below open the [local development workspace](http://localhost:15321/home). Each operation has an `md_document` class, an object form and SQL triggers under **Warehouse → Documents** (`demo_subsystems.stock_documents$`). Receipts, sales, transfers, audits, minimum stock levels and write-offs have print templates. Payments have no stock lines or print command. Minimum stock levels set thresholds.

When you create a document or use **Copy** (F9), the standard date starts at midnight on the browser's local calendar day. Creating a document preserves an explicit nonempty date. Opening an existing document preserves its stored timestamp. A copy starts with an empty number.

Focusing or selecting an automatically assigned number is safe. The first edit opens a TypeSer confirmation dialog. Choose **Yes** to apply the edit once, including pasted text. Choose **No** or press **Esc** to keep the previous value and selection. Focus returns to the number field. Leaving the field and returning starts a new editing session. Leave the number empty for automatic numbering on save.

Inventory valuation, Sales and gross profit, Expenses by category, and Customer and Supplier balances support **Configure list**, quick filters and search. Each tab has its own selection. The totals and **Print / XLSX** include every matching row across pages, in list order. For example, set Inventory valuation to January 31, 2025 and filter **Code = 101**. The North and South positions total $950. On the settlement detail tab, document volume adds invoice and payment amounts without signs. Use Summary for the closing balance.

Profit and loss has its own statement preview. Inventory movements is an on-screen report. [Dynamic View report limits](dynamic-list-settings.md#totals-and-full-list-exports)

| Scenario | TypeSer `demo_typeser` object(s) | Posting scope & accepted demo boundaries |
| --- | --- | --- |
| Purchase receipt | [`demo_purchase_receipt`](http://localhost:15321/goods-receipts) (`demo_purchase_receipt_line`), route `/goods-receipts` | Single-step warehouse receipt in USD; posts atomically to `demo_sku_stock`, `demo_sku_cost`, and `demo_settlement` (`payable$`) without VAT, contracts, or separate landed-cost allocation. |
| Sales invoice | [`demo_sales_invoice`](http://localhost:15321/goods-expenses) (`demo_sales_invoice_line`), route `/goods-expenses` | Recognizes revenue and moving-average COGS immediately on shipment in `demo_sales`, `demo_sku_stock`, `demo_sku_cost`, and `demo_settlement` (`receivable$`); separates commercial sales from internal write-offs. |
| Stock transfer | [`demo_stock_transfer`](http://localhost:15321/warehouse-transfers) (`demo_stock_transfer_line`), route `/warehouse-transfers` | Immediate two-sided quantity and moving-average cost transfer in one transaction (`demo_sku_stock`, `demo_sku_cost`); destination average blends prior and incoming stock while total inventory value stays invariant. |
| Internal consumption / write-off | [`demo_stock_write_off`](http://localhost:15321/stock-write-offs) (`demo_stock_write_off_line`), route `/stock-write-offs` | Direct per-line `demo_expense_category` assignment; supports multiple lines for the same SKU under different expense categories with exact penny-preserving cost allocation into `demo_expenses`. |
| Inventory count, shortages & surplus | [`demo_warehouse_audit`](http://localhost:15321/warehouse-audits) (`demo_warehouse_audit_line`), route `/warehouse-audits` | Computes book stock immediately before `(date$, ref$)`, excluding its own prior movements (preventing double write-off on repost). Shortages post to `demo_expenses` (`Inventory shortages`); surpluses increase `demo_sku_cost` at current average (or required explicit `surplus_price$` when book stock is empty) and surface in P&L as Other income. |
| Minimum stock levels | [`demo_minimum_stock`](http://localhost:15321/minimum-stock-levels) (`demo_minimum_stock_line`), route `/minimum-stock-levels` | Posts exclusively to `demo_sku_minimum` daily information register without touching inventory quantity, cost, or settlements. |
| Payments & settlements | [`demo_payment`](http://localhost:15321/payments) at `/payments` supports customer payments, supplier payments and owner contributions | Customer and supplier payments reduce balances in `demo_settlement` under transaction locks. An owner contribution debits cash and credits equity without creating a settlement. |
| Cost calculation | Shared SQL helpers (`demo_stock_compute_outflow`, `demo_stock_validate_history`) called from each document's `$post` trigger | Immediate exact decimal moving average per `(warehouse$, sku$)` (`C = V` when `q = Q`, else `round(V * q / Q, 2)`) avoids a separate month-end batch job while keeping inventory value and COGS strictly reconciled after every transaction. |

## Register model

| Register | Type | Dimensions | Resources | Attributes | Recorders |
| --- | --- | --- | --- | --- | --- |
| `demo_ledger` | `md_accounting_register` with correspondence and [`demo_accounts`](http://localhost:15321/chart-of-accounts) | Debit and credit warehouse, counterparty | `amount$` in USD | Document number and memo | `demo_ledger_recorder` accepts receipts, invoices, transfers, write-offs, audits and payments |
| `demo_sku_stock` | `md_accumulation_register` (Balance) | `warehouse$`, `sku$` | `quantity$` (`numeric(15,3)`) | `line_no$` | `demo_stock_recorder` (`demo_purchase_receipt \| demo_sales_invoice \| demo_stock_transfer \| demo_stock_write_off \| demo_warehouse_audit`) |
| `demo_sku_cost` | `md_accumulation_register` (Balance) | `warehouse$`, `sku$` | `cost$` (`numeric(15,2)`) | `line_no$` | `demo_stock_recorder` (`demo_purchase_receipt \| demo_sales_invoice \| demo_stock_transfer \| demo_stock_write_off \| demo_warehouse_audit`) |
| `demo_settlement` | `md_accumulation_register` (Balance) | `counterparty$`, `debt_kind$` | `amount$` (`numeric(15,2)`) | — (header-level) | `demo_settlement_recorder` (`demo_purchase_receipt \| demo_sales_invoice \| demo_payment`) |
| `demo_sales` | `md_turnover_register` (Turnovers) | `customer$`, `warehouse$`, `sku$` | `quantity$`, `revenue$`, `cost$` | `line_no$` | [`demo_sales_invoice`](http://localhost:15321/goods-expenses) |
| `demo_expenses` | `md_turnover_register` (Turnovers) | `category$`, `warehouse$`, `sku$` | `quantity$`, `amount$` | `line_no$` | `demo_expenses_recorder` (`demo_stock_write_off \| demo_warehouse_audit`) |
| `demo_sku_minimum` | `md_info_register` (Daily, SliceLast) | `warehouse$`, `sku$` | `minimum$` (`numeric(15,3)`) | — | [`demo_minimum_stock`](http://localhost:15321/minimum-stock-levels) |

## Backdated edits and history protection strategy

Warehouse uses **strict dependent-history rejection** rather than silent cascading reposting:

1. **Audit period close:** any posted [`demo_warehouse_audit`](http://localhost:15321/warehouse-audits) continues to close earlier document dates on its warehouse (preserved from the existing Warehouse rules).
2. **Stock & cost dependency guard:** changing, unposting, or backdating a stock/cost document is rejected whenever any later posted document depends on a touched `(warehouse$, sku$)` (an outflow, transfer, or later audit after the earliest affected `(period$, ref$)` position) and the document's stock/cost movements actually changed. Re-posting an unchanged document succeeds idempotently.
3. **Settlement dependency guard:** changing, unposting, or backdating a receipt, sales invoice, or payment is rejected whenever the chronological running balance for any touched `(counterparty$, debt_kind$)` would drop below `$0.00` at any later payment.
4. **Actionable, RLS-safe diagnostics:** when rejected, the server reports the reason, the first **visible** blocking dependent document (never leaking restricted private warehouse or counterparty identifiers to unprivileged users), and the exact correction order (cancel posting of later dependent documents in reverse chronological order, apply the change, and post them again).

## Control scenario (January 2025, zero opening balances)

On January 2 the owner deposits $5,000 into the operating bank account. Both warehouses have zero opening inventory. The following nine operations take place between January 6 and January 14.

1. `NTH000001` ([`demo_purchase_receipt`](http://localhost:15321/goods-receipts), `2025-01-06 09:00`) — Purchase receipt at North from `Meadow Foods`: `Rolled oats` 100 kg × \$10.00 (\$1,000.00), `Black tea` 24 box × \$25.00 (\$600.00). Total **\$1,600.00** (2 line items; no mixed-unit quantity total).
2. `SI-NTH000001` ([`demo_sales_invoice`](http://localhost:15321/goods-expenses), `2025-01-07 09:00`) — Sales invoice at North to `Northside Bakery`: `Rolled oats` 8 kg × \$20.00 = \$160.00; COGS \$80.00; Gross profit \$80.00.
3. `TBW000001` ([`demo_stock_transfer`](http://localhost:15321/warehouse-transfers), `2025-01-08 09:00`) — Stock transfer North → South: `Rolled oats` 20 kg (\$200.00 moved from North to South).
4. `AU-NTH000001` ([`demo_warehouse_audit`](http://localhost:15321/warehouse-audits), `2025-01-09 09:00`) — Warehouse audit at North: `Rolled oats` plan 72 kg, fact 71 kg → 1 kg shortage, \$10.00 to `Inventory shortages`. (Minimum stock document `MN-NTH000001`, [`demo_minimum_stock`](http://localhost:15321/minimum-stock-levels), `2025-01-10 09:00` sets North `Rolled oats` minimum = 80 kg, `Black tea` = 24 box without affecting stock or cost.)
5. `STH000001` ([`demo_purchase_receipt`](http://localhost:15321/goods-receipts), `2025-01-10 10:00`) — Purchase receipt at South from `Meadow Foods`: `Rolled oats` 10 kg × \$16.00 = \$160.00. South holds 30 kg for \$360.00 (**\$12.00/kg** average); North remains **\$10.00/kg**.
6. `SI-STH000001` ([`demo_sales_invoice`](http://localhost:15321/goods-expenses), `2025-01-11 09:00`) — Sales invoice at South to `Northside Bakery`: `Rolled oats` 7 kg × \$20.00 = \$140.00; COGS \$84.00; Gross profit \$56.00.
7. `WO-STH000001` ([`demo_stock_write_off`](http://localhost:15321/stock-write-offs), `2025-01-12 09:00`) — Stock write-off at South: 1 kg `Rolled oats` to `Customer samples` (\$12.00) and 2 kg `Rolled oats` to `Internal consumption` (\$24.00).
8. `PAY000001` ([`demo_payment`](http://localhost:15321/payments), `2025-01-13 09:00`) — Supplier payment to `Meadow Foods`: \$1,000.00 (Payable: \$1,760.00 → **\$760.00**).
9. `PAY000002` ([`demo_payment`](http://localhost:15321/payments), `2025-01-14 09:00`) — Customer payment from `Northside Bakery`: \$200.00 (Receivable: \$300.00 → **\$100.00**).

Resulting control totals:
- **Inventory valuation:** North `Rolled oats` 71 kg @ \$10.00 = \$710.00; North `Black tea` 24 box @ \$25.00 = \$600.00; South `Rolled oats` 20 kg @ \$12.00 = \$240.00 → **Total \$1,550.00**.
- **Cost conservation:** \$1,550.00 (inventory) + \$164.00 (COGS) + \$46.00 (expenses) = **\$1,760.00** (purchases \$1,600 + \$160).
- **Profit and loss:** Revenue \$300.00 − COGS \$164.00 = Gross profit **\$136.00** − Expenses \$46.00 (\$10.00 + \$12.00 + \$24.00) = **Financial result \$90.00**.
- **Balances:** Receivable (`Northside Bakery`) = **\$100.00**; Payable (`Meadow Foods`) = **\$760.00**.

## Follow the chain: document → register movements → report

Every commercial figure in the Warehouse demo is calculated by transactional PostgreSQL posting triggers and queried directly from accumulation and turnover registers:

| Stage | Form / Entry Point | Server Handler (PL/pgSQL) | Registers & Reports |
| --- | --- | --- | --- |
| Document validation & defaults | [Purchase receipt form](../solutions.demo/demo_typeser/forms/demo_purchase_receipt$form_object.tsx), [Sales invoice form](../solutions.demo/demo_typeser/forms/demo_sales_invoice$form_object.tsx), [Stock write-off form](../solutions.demo/demo_typeser/forms/demo_stock_write_off$form_object.tsx), [Payment form](../solutions.demo/demo_typeser/forms/demo_payment$form_object.tsx) | [Purchase receipt prepare](../solutions.demo/demo_typeser/triggers/demo_purchase_receipt$prepare-before_write.sql), [Sales invoice prepare](../solutions.demo/demo_typeser/triggers/demo_sales_invoice$prepare-before_write.sql), [Payment prepare](../solutions.demo/demo_typeser/triggers/demo_payment$prepare-before_write.sql) | Validates roles, non-negative quantities/prices, line-level amounts, and audit period locks before saving. |
| Transactional posting & costing | **Post** / **Post and close** in document lists and object forms under **Warehouse → Documents** | [Purchase receipt post](../solutions.demo/demo_typeser/triggers/demo_purchase_receipt$post-on_write.sql), [Sales invoice post](../solutions.demo/demo_typeser/triggers/demo_sales_invoice$post-on_write.sql), [Stock transfer post](../solutions.demo/demo_typeser/triggers/demo_stock_transfer$post-on_write.sql), [Stock write-off post](../solutions.demo/demo_typeser/triggers/demo_stock_write_off$post-on_write.sql), [Warehouse audit post](../solutions.demo/demo_typeser/triggers/demo_warehouse_audit$post-on_write.sql), [Payment post](../solutions.demo/demo_typeser/triggers/demo_payment$post-on_write.sql) | Each document writes only its own registers (`demo_sku_stock`, `demo_sku_cost`, `demo_settlement`, `demo_sales`, `demo_expenses`, `demo_ledger`, `demo_sku_minimum`) inside one transaction with shared advisory locks and history guards. |
| Document valuation & print note | [Sales invoice form](../solutions.demo/demo_typeser/forms/demo_sales_invoice$form_object.tsx), [Warehouse note printer](../solutions.demo/demo_typeser/shared-ui/printing/warehouse-note.ts) | [Document valuation RPC](../solutions.demo/demo_typeser/triggers/demo_stock_document_valuation-custom_trigger.sql), [Print RPC](../solutions.demo/demo_typeser/triggers/demo_stock_print-custom_trigger.sql) | Shows posted COGS, gross profit, and expense breakdown on the document; prints USD totals and line counts without summing mixed units. |
| Inventory, sales, debt & P&L reports | [Inventory valuation](../solutions.demo/demo_typeser/forms/demo_inventory_valuation.tsx), [Inventory movements](../solutions.demo/demo_typeser/forms/demo_inventory_movements.tsx), [Sales and gross profit](../solutions.demo/demo_typeser/forms/demo_sales_profit.tsx), [Customer balances](../solutions.demo/demo_typeser/forms/demo_customer_balances.tsx), [Supplier balances](../solutions.demo/demo_typeser/forms/demo_supplier_balances.tsx), [Expenses by category](../solutions.demo/demo_typeser/forms/demo_expenses_by_category.tsx), [Profit and loss](../solutions.demo/demo_typeser/forms/demo_profit_loss.tsx) | [Profit and loss RPC](../solutions.demo/demo_typeser/triggers/demo_profit_loss_report-custom_trigger.sql), [Counterparty balance RPC](../solutions.demo/demo_typeser/triggers/demo_counterparty_balance-custom_trigger.sql), [Shared RLS & costing rules](../solutions.demo/demo_typeser/triggers/demo_stock_rules-on_configuration_pre_policies.sql) | Queries register balances and turnovers under PostgreSQL RLS with polymorphic drill-downs back to source documents and XLSX export. |

## Public read-only demo vs local writable copy

- **Public read-only demo:** Guests browse the built-in January 2025 walkthrough (`North warehouse`, `South warehouse`, `Meadow Foods`, `Northside Bakery`, and `PackWorks Supply`) across both the ERP workspace and the Warehouse Portal without signing in. Restricted private warehouses (`West cold storage`, `East transit hub`) and their private counterparties remain isolated by PostgreSQL RLS. Edit and creation prompts are hidden in read-only sessions.
- **Local writable copy:** Run the demo locally to create, edit, post, repost, and cancel documents, load the resumable small or large trading packs in **Warehouse → Initial setup**, or grant/revoke the **Finance** role in **Warehouse access**. Operators without the **Finance** grant cannot read cost, profit, expense, or settlement registers, and stock transfers require access to both warehouses.

Operators with catalog edit rights for selected warehouses can edit private counterparties only when both the original and the proposed warehouse are in their scope. Editing a public counterparty or making a private one public requires catalog edit rights for all warehouses.

The **Profit and loss** report reads the summary, expense categories and source documents in one database snapshot. The January walkthrough on **Home** also reads its figures and document links together. A posting that commits while either view is loading appears on the next refresh.

## Correct one purchase receipt

Use your own [local Warehouse](demo.md) with document editing rights and **Finance** visibility. Choose a warehouse and an SKU with no movement history, a supplier and a customer with zero balances, and dates in an open period. Use fresh records if necessary. Leave the January walkthrough unchanged. Its North audit closed the earlier dates.

1. **Post the receipt.** In **Warehouse → Documents → Purchase receipts**, choose **Create**. Set the date, **Supplier** and **Warehouse**. Under **Lines**, choose **Add row**, select the SKU and enter **Quantity** 10 and **Price (USD)** 2. Choose **Post** and note the **Document number**. Open **Warehouse → SKU stock**. The report opens on North by default. Set **Warehouse** to the one on your receipt and find your SKU. Its **Stock** should be 10.
2. **Correct the quantity.** Reopen that receipt by number. Change **Quantity** to 8, keep the price at 2 and check that **Amount (USD)** is 16. Choose **Post**. Check the same SKU and warehouse in **SKU stock** for 8 units. The next two reports default to January 2025, so check their dates before reading the amounts.
   - In **Warehouse → Inventory valuation**, choose **Jump to → Current** or set **As of** to a date that includes the receipt. Select the same **Warehouse** and **SKU**. The row should show **Quantity** 8 and **Inventory value** \$16.
   - In **Finance → Supplier balances**, choose **Jump to → All time** or a **Period** that includes the receipt. Select the **Supplier** from the receipt. On **Summary**, the supplier’s **Closing balance** should be \$16.
3. **Post again.** Choose **Post** on the same receipt without changing it. Refresh the reports and check the filters again. Your SKU should still have 8 units worth \$16 at that warehouse. The supplier’s closing balance should still be \$16.
4. **Sell two units.** In **Warehouse → Documents → Sales invoices**, create a later invoice for the same warehouse and SKU. Select the **Customer** and post two units at \$3 each.
   - In **Finance → Sales and gross profit**, choose **Jump to → All time** or a **Period** that includes the sale. Select the invoice’s **Warehouse**, **SKU** and **Customer**. On **Summary**, check that row for \$6 **Revenue** and \$4 **COGS** (cost of goods sold).
   - Recheck **SKU stock** for 6 units. In **Inventory valuation**, use **Current** or a date that includes the sale. The remaining stock should be worth \$12. In **Supplier balances**, the supplier’s **Closing balance** should still be \$16.
5. **Try to change the purchase price.** On the original receipt, keep eight units and try posting a price of \$3. Look for the [history check](#backdated-edits-and-history-protection-strategy) naming the later invoice. Choose **Reread** to discard the attempted edit. The receipt should still show \$2 per unit. Check that the invoice and all four reports still show the results from step 4.

Compare [the posting handler](../solutions.demo/demo_typeser/triggers/demo_purchase_receipt$post-on_write.sql) with [the same sequence in SQL](../src/test/demo/check-warehouse-commerce.sql#L345-L512). Reposting replaces one document’s entries. Creating a second receipt records another delivery.

## Local schema recreation and fresh test database

### Recreating the local development schema

Because the trading extension replaces the legacy single `demo_stock_document` schema with seven dedicated document classes and the 9-operation commercial ledger (`NTH000001`–`PAY000002`), recreate and republish the local development `demo_typeser` schema when moving from an older checkout:

```sh
node scripts/typeser.mjs recreate dev demo_typeser
node scripts/typeser.mjs save-to-pg dev demo_typeser
```

### Fresh disposable test database

Use a platform source checkout containing the [`$receipt_correction$` block](../src/test/demo/check-warehouse-commerce.sql#L345-L512). The 2.0.14 tag predates this test, and an installed npm package may omit `src/test`. From the checkout root, use Node.js 24 or later and run `npm ci` once. Install PostgreSQL 18 with `initdb`, `pg_ctl` and `psql`. Set `TYPESER_PG_BIN` to their directory if necessary. Run as an ordinary user.

```sh
node src/test/postgres/run-demo-postgres-suite.mjs
```

The suite starts a temporary cluster on loopback, prepares its own database and removes the cluster afterwards. You can leave your development database stopped. Look for this line in the commerce results and a zero exit code for the whole suite.

```text
PASS receipt correction: 10 -> 8 -> 8, sold 2, dependent price change rejected, balances unchanged
```

The test reads the stock report and active entries after each save. It checks the original receipt number and reference, one active entry per affected register, and the saved documents and entries before and after the refused edit. The suite also covers all seven document classes, the nine control operations, rounding, access rules, resumable loading and concurrent postings.
