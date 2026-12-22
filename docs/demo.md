# Explore the demo

To edit documents locally, [run Warehouse in Docker](docker-dev.md) or [start with npm](getting-started.md#npm). The January trading example requires TypeSer 2.0.10 or later.

Open **Home** for the developer overview and the six-step **Follow a transaction through the books** walkthrough. On the integration site, **Integrations → Requests** opens the shared request list and its own Home links to the MCP endpoint.

In QA and production, guests and accounts without the `corp` flag can browse the built-in public walkthrough and reports that their permissions allow; edit and creation prompts are hidden in read-only sessions. Saving, posting, or revising documents requires a writable corporate account in your own local dev environment. [Application sources and host](source-authoring.md#install-the-platform-and-its-matching-java-host) · [Warehouse trading, costing and settlements](warehouse-commerce.md)

Open **Warehouse** (including **Documents** and **Catalogs**) or **Finance** to explore the end-to-end commercial flow. **Platform features** groups seventeen working examples into six sections. Search for `excel print`, `rls folder`, `markdown mask` or `mcp widget` to find examples by their controls and behavior. Each example has a collapsible Markdown guide and a source file. [Feature guide](demo-features.md)

## Warehouse trading, inventory and finance

Open **Warehouse → Initial setup** to choose a demo pack for your installation. Both packs cover 20 item kinds, multiple months of commercial trading documents (purchase receipts at varying prices, sales invoices, transfers, stock write-offs, warehouse audits, and supplier/customer payments), and dozens of counterparties. The small pack adds 60 SKUs and 40 stock movement documents (plus 12 payments) across five public warehouses; the large pack expands this to 3,600 SKUs and 10,000 movement documents. The packs also post 105 or 6,300 minimum stock documents across all seven warehouses, including West cold storage and East transit hub. The built-in January 2025 walkthrough stays isolated in its own opening period with zero prior balances so its control totals remain reproducible before and after loading a pack. Loading or rebuilding a pack requires catalog, document and finance edit rights for **all warehouses**. Pause or close the form between batches and select the same pack to resume.

Keep the form open for continuous loading. Once the catalog is ready, each request posts up to eight documents and commits their register movements. A large pack can take tens of minutes. The form tracks movement and minimum documents separately. On an installation that already has the movement pack, select the same size to add its missing minimums. **Rebuild pack minimums** restores the generated thresholds in their original documents. This replaces edits to those documents. The walkthrough and documents you created retain their values. A second session and a reopened form share the same saved position. For the reusable SQL writer and resumable batch RPC pattern used here, see [Saving objects from SQL](sql-triggers-and-rls.md#saving-objects-from-sql) and [Resumable batch setup RPC pattern](sql-triggers-and-rls.md#resumable-batch-setup-rpc-pattern).

With a new large pack, type `M4` in **Item (SKU)** on a shipping box line. Compare **M4×10 pan screw** and **M4×16 pan screw**. The number after × is the length in millimetres. Each family has four variants and 15 sizes. Resuming a pack or expanding a small pack preserves items already loaded.

In **Items (SKUs)**, follow **Food & drink → Roasted coffee → Colombian coffee beans**. Open **Coffee CO 250g med** to check the full country of origin, roast level and net weight. Under **Office & electronics → Charging cables**, connector pair, jacket material and cable length distinguish the variants. Shipping cartons have board construction, internal dimensions and a rated payload. To reuse this pattern, define each characteristic's value type in **Item properties**, assign it in **Properties by item kind**, then enter the values on the SKU form.

Open **Warehouse → SKU stock** or follow the six direct links in **Follow a transaction through the books** on **Home**. Expand **Pantry** and compare **Rolled oats** at **North warehouse** (71 kg at \$10.00/kg = \$710.00) and **South warehouse** (20 kg at \$12.00/kg = \$240.00). Nine chronological January 2025 operations drive the numbers: `NTH000001` buys 100 kg of oats at \$10/kg and 24 boxes of black tea at \$25/box (\$1,600.00 across 2 line items), `SI-NTH000001` sells 8 kg at \$20/kg (COGS \$80, gross profit \$80), `TBW000001` transfers 20 kg (\$200) to South, `AU-NTH000001` records a 1 kg North shortage (\$10 to `Inventory shortages`), `STH000001` buys 10 kg at South for \$16/kg (blending South's moving average to \$12.00/kg while North stays at \$10.00/kg), `SI-STH000001` sells 7 kg from South at \$20/kg (COGS \$84, gross profit \$56), `WO-STH000001` writes off 1 kg to `Customer samples` (\$12) and 2 kg to `Internal consumption` (\$24), `PAY000001` pays \$1,000 to `Meadow Foods` (leaving \$760.00 payable), and `PAY000002` collects \$200 from `Northside Bakery` (leaving \$100.00 receivable). **Shipping carton** under **Supplies** also appears in **SKU stock** when its balance is zero.

Check the resulting reports across **Warehouse** and **Finance**: **Warehouse → Inventory valuation** (\$1,550.00 total) and **Inventory movements**, **Finance → Sales and gross profit** (\$300.00 revenue, \$164.00 COGS, \$136.00 gross profit, 45.33% margin), **Customer balances** (\$100.00), **Supplier balances** (\$760.00), **Expenses by category** (\$46.00), and **Profit and loss** (\$90.00 net financial result with drill-down to source documents). See the full register schema, architectural choices, and source handler links in [Warehouse trading, costing and settlements](warehouse-commerce.md#follow-the-chain-document--register-movements--report).

Open **Warehouse → Documents → Minimum stock levels** to see the threshold document for **North warehouse**. Each line sets a minimum for one SKU, effective from the document date. The pack revises thresholds three times for 75% of its SKUs at each warehouse. An explicit zero represents purchasing on demand. The daily information register keeps the history. Reposting replaces that document’s entries. Cancelling its posting makes the previous threshold effective again.

In **SKU stock → Pantry**, **Rolled oats** has 71 kg against a minimum of 80. Only its **Stock** cell is highlighted. **Black tea** has 24 boxes against a minimum of 24. A blank **Minimum stock** means no threshold was set for that warehouse and item. Open **All actions → Configure list… → Conditional appearance** and edit **Below minimum stock** to inspect the two-field comparison and the named style. [Author a list appearance rule](source-authoring.md#format-list-rows-and-individual-fields)

Double-click a SKU to open its catalog card, or use **Create** and **Create group** to add an item or folder. When a page contains only folders, the report reads the catalog. For items it also reads the latest minimums and balances for the selected warehouse. Posting a warehouse document updates the totals for the affected warehouse and SKU pairs. The stock column reads those stored totals through `demo_sku_stock.balance(, warehouse$ = &warehouse)`. When a query asks for stock at a specific time, or access rules hide individual movements within a pair, the platform calculates the balance from the movements the user can read.

Under **Warehouse → Documents**, open **Purchase receipts** (`/goods-receipts`), **Sales invoices** (`/goods-expenses`), **Stock transfers** (`/warehouse-transfers`), **Stock write-offs** (`/stock-write-offs`), **Warehouse audits** (`/warehouse-audits`), **Minimum stock levels** (`/minimum-stock-levels`), or **Payments** (`/payments`). Each document type is its own dedicated `md_document` class that posts movements only to the registers it owns—`demo_sku_stock`, `demo_sku_cost`, `demo_settlement`, `demo_sales`, `demo_expenses`, or `demo_sku_minimum`—in a single PostgreSQL transaction ([purchase receipt posting trigger](../solutions.demo/demo_typeser/triggers/demo_purchase_receipt$post-on_write.sql), [sales invoice posting trigger](../solutions.demo/demo_typeser/triggers/demo_sales_invoice$post-on_write.sql), [payment posting trigger](../solutions.demo/demo_typeser/triggers/demo_payment$post-on_write.sql)). A transfer moves both quantity and moving-average cost from the source warehouse to the destination warehouse without changing total company inventory value. Editing or cancelling a document is allowed when no later dependent stock, cost, audit, or settlement history is broken; otherwise the server rejects the change and names the first visible blocking document.

On desktop, choose **Add row**, select an SKU and enter **Quantity** (and **Price** on receipts and sales, or **Expense category** on write-offs) in the same row. Choose **Maximize form** next to the close button to give the lines more space. Mixed-unit documents show the **line count** and **USD total** instead of summing kilograms with boxes. On posted sales invoices, audits, and write-offs, the form displays a live **Posted valuation** summary (revenue, COGS, gross profit, or expense breakdown) for sessions with finance visibility. On a phone, **Add row** opens the line editor. [Table input and footer example](source-authoring.md#edit-table-rows-and-show-totals)

The standard document number `code$` is a string. Leave it blank to allocate a warehouse prefix plus six digits at save, or enter a unique number. Transfers use the `TBW` series. **Save** keeps the current posting state.

In a warehouse document journal, open **All actions → Group by** and choose **Posted** to separate posted documents from drafts. Receipts, expenses, audits and minimum stock levels also offer **Warehouse**. Transfers offer **From warehouse** and **To warehouse** independently. The number, date and warehouse headers support sorting. To find documents marked for deletion, use the cell's quick filter. Choose **Flat list** to return to individual documents. [Configure grouping and sorting by field](source-authoring.md#choose-which-fields-a-list-can-group-or-sort)

In **Goods receipts** or **Transfers between warehouses**, right-click a warehouse cell and choose **Filter** to show documents for that warehouse. Remove the chip to restore the journal. On a phone, tap the cell and then **⋮** on its row. Check several documents to see the posting and deletion commands your account can run. In a warehouse journal, **Copy links** copies a link to each selected document when the site's link commands are enabled.

Choose **Print** in a warehouse journal or a saved document to open its note. Check several rows to print them together. In **SKU stock**, choose **Print SKU stock** to explore the category groups, open an item from its quantity report, or download a workbook. [Author a spreadsheet and print template](spreadsheet-documents.md)

To count a warehouse, start a new **Warehouse audit**, choose the warehouse and select **Fill quantity plan**. The plan lists items with a nonzero balance. Enter **Quantity fact** for each item, including zero for an item you did not find. Posting records the difference between fact and plan, and closes earlier movements for that warehouse. Refilling the plan keeps counts already entered.

Under **Warehouse → Catalogs → Items (SKUs)**, open **Rolled oats** to see an ingredient with a shelf life of 180 days. **Black tea** is a product with country of origin **India** and organic certification selected. To add a field, create a definition in **Item properties** and assign it under **Properties by item kind**. It then appears on items of that kind. **Item kinds**, **Units of measure** and **Warehouses** are editable catalogs.

In **Warehouse access**, an administrator can grant catalog editing, document editing, and **Finance** visibility independently. Operators without the **Finance** flag see physical stock quantities on their permitted warehouses, while PostgreSQL RLS hides cost valuation, COGS, gross profit, expense registers, and counterparty settlements in forms, reports, prints, and exports. Enter an account email for an individual grant. To share permissions, select **Access group**, name the group and add accounts to **Group members**. [Original warehouse walkthrough](https://www.youtube.com/watch?v=gchmk6z5qsQ)

## Attach a file to a warehouse record

Open a saved goods receipt, expense, transfer, audit or minimum stock document. **Lines** opens first. On **Attachments**, choose **Attach file**, select a file and save the attachment. Select its row to open or delete it. A new document gains the tab after its first save. SKU cards also have **Go to → Attachments**.

In **Purchase receipts**, open **NTH000001** and download the PDF receiving note. Its period was closed by the audit **AU-NTH000001**. Open that audit to preview the stock count image. On the initial dataset it also accepts uploads. Once a later inventory has closed its period, use the latest posted audit of the same warehouse to try adding or deleting a file. The **TBW000002** transfer manifest is visible to the West perspective. East and guest visitors see only files whose owners they can read. Editing and deleting a file require write access to its owner, including both warehouses for a transfer.

## Add an SKU characteristic

In **Warehouse → Catalogs → Item properties**, define a property and its type. Assign it to an item kind under **Properties by item kind**. Reopen an SKU of that kind, enter a value, save and reopen the card. Compare the Shelf life of an Ingredient with the Country of origin and Organic certification of a Finished product.

## Edit a form caption

Which **Home** did you open? The [public Warehouse](https://typeser.com/home) lets guests explore the example and its reports. To change a caption, choose one of the local projects below.

### Your own application installed with npm

From a new parent directory, with the [npm prerequisites](getting-started.md#npm) installed, keep the suggested schema `training` and choose **new** for a disposable local database. In Windows PowerShell use `npm.cmd` in place of `npm`.

```sh
npm create typeser@2.0.18 training -- --with-demo
cd training
npm run dev
```

1. Keep the terminal running. Open the URL labelled **training**. For Warehouse, use **Demo app** and open **Home** at `/home`. Its sources come from the installed `typeser` dependency. You can edit local Warehouse documents if your account has write access.
2. Open `solutions/training/forms/empty_home.tsx`. In `FormJSX`, change `<Content$ title$="training"/>` to `<Content$ title$="My first TypeSer change"/>`. The [blank template](../solutions.demo/empty_template/forms/empty_home.tsx) says `Blank application`, which the wizard replaces with the project name.
3. From a second terminal in `training`, run `npm run save:sites` and `npm run typecheck`. The blank app imports the form directly, so Vite may already show the new caption. Save Sites also generates the site copy. Reload **training → Home** and look for **My first TypeSer change**.
4. Restore `title$="training"` on `Content$`, repeat both commands and reload Home. The caption should be **training** again.

### Warehouse in a platform checkout

Use an isolated checkout with its [own initialized development database and Java host](operations.md#start-the-java-host-from-a-checkout). Complete the first-time database setup before this exercise. From the checkout root, start the dev host with `java -jar dist/typeser-host.jar --spring.profiles.active=dev` if it is stopped. In another terminal run `npm run start-demo` and open `/home` on the printed **dev / Demo app** address.

1. In [`solutions.demo/demo_typeser/forms/demo_home.tsx`](../solutions.demo/demo_typeser/forms/demo_home.tsx), find `<h1>Warehouse &amp; trading</h1>` inside `HomeHero$`. This is the visible **Warehouse & trading** heading. Replace that element with `<h1>My first TypeSer change</h1>`.
2. In a separate terminal at the root of that checkout, confirm that the dev target is your disposable Warehouse. Run the following commands and reload Home. Check for **My first TypeSer change**.

```sh
node scripts/typeser.mjs save-sites dev demo_typeser --dry-run
node scripts/typeser.mjs save-sites dev demo_typeser
npm run typecheck
```

3. Restore `<h1>Warehouse &amp; trading</h1>`, repeat the commands and reload Home. The original heading should reappear.

In both projects, edit only the canonical form. Leave `node_modules/` and generated `sites/` files untouched. The initial setup prepares the database. A caption change needs no further **Save to PG**. [Workflow for model changes](source-authoring.md#run-from-node)

## Requests and the integration site

In **Requests**, create a draft and choose **Fill example / Repeat**. The guide fills the title and status through the controls. **Stop** leaves the current edits in the draft. **Save** submits it. From Home, choose **Open Integration / MCP ↗** to open the other site. It has a standard Requests editor and its own sign-in. Choose **Open application site** to return to the workspace registered in that environment. [Trace a request save](engineering-tour.md) · [MCP operations](integrations.md)

## Warehouse Portal

On the local dev registry, the [Warehouse Portal](http://localhost:15341/home) shows balances, documents and movements for the warehouses visible to the session. A fresh database starts with North and South open to guests. Loading the optional warehouse pack adds three public warehouses. Sign in and open either manager link to include West cold storage or East transit hub. West can follow the North-to-West transfer. East can inspect its own inventory count. Choose **Print stock** for the selected warehouse.

The [public standard workspace](http://localhost:15351/home) uses the same site projection as the [corporate workspace](http://localhost:15321/home). The manager comparison links use the public channel because both demo managers have ordinary visitor accounts. A signed-in corporate account can launch either public perspective from Home.

In the corporate workspace, an administrator can open **Service → Recalculate totals** or **All functions → Standard → Recalculate totals** from the gear menu. Select **Stock movements** to [rebuild its balances](registers-and-queries.md#recalculate-totals). Posting may wait during the rebuild.
