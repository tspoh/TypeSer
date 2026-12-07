# Explore the demo

Open **Home** for the developer overview. On the integration site, **Integrations → Requests** opens the shared request list and its own Home links to the MCP endpoint.

In QA and production, guests and accounts without the `corp` flag can browse the data their permissions allow. Saving changes from a form or an MCP tool requires a corporate account with the usual application permissions. To try the write examples, use a writable copy of the warehouse demo configuration in your own dev environment. [Application sources and host](source-authoring.md#install-the-platform-and-its-matching-java-host)

Open **Warehouse → SKU stock** to explore inventory. **Platform features** groups seventeen working examples into six sections. Search for `excel print`, `rls folder`, `markdown mask` or `mcp widget` to find examples by their controls and behavior. Each example has a collapsible Markdown guide and a source file. [Feature guide](demo-features.md)

## Warehouse inventory

Open **Warehouse → Initial setup** to choose a demo pack for your installation. Both packs cover 20 item kinds. The small pack adds 60 SKUs and 40 movement documents across five public warehouses. The large pack expands this to 3,600 SKUs and 10,000 movement documents with 5–10 lines each. The packs also post 105 or 6,300 minimum stock documents across all seven warehouses, including West cold storage and East transit hub. You can also keep the built-in warehouse walkthrough below. Loading or rebuilding a pack requires catalog and document edit rights for **all warehouses**. These rights can come from separate personal or group grants. The included audits close earlier document dates at each warehouse. Pause or close the form between batches and select the same pack to resume.

Keep the form open for continuous loading. Once the catalog is ready, each request posts up to eight documents and commits their register movements. A large pack can take tens of minutes. The form tracks movement and minimum documents separately. On an installation that already has the movement pack, select the same size to add its missing minimums. **Rebuild pack minimums** restores the generated thresholds in their original documents. This replaces edits to those documents. The walkthrough and documents you created retain their values. A second session and a reopened form share the same saved position. For the reusable SQL writer and resumable batch RPC pattern used here, see [Saving objects from SQL](sql-triggers-and-rls.md#saving-objects-from-sql) and [Resumable batch setup RPC pattern](sql-triggers-and-rls.md#resumable-batch-setup-rpc-pattern).

In **Items (SKUs)**, follow **Food & drink → Roasted coffee → Colombian coffee beans**. Each item has an origin, roast level and net weight in grams. Under **Office & electronics → Charging cables**, connector pair, jacket material and cable length distinguish the variants. Shipping cartons have board construction, internal dimensions and a rated payload. To reuse this pattern, define each characteristic's value type in **Item properties**, assign it in **Properties by item kind**, then enter the values on the SKU form.

Open **Warehouse → SKU stock**. Expand **Pantry** and compare **Rolled oats** at **North warehouse** (71 kg) and **South warehouse** (20 kg). The four example documents explain the northern balance. A receipt brings in 100 kg, an expense issues 8 kg, a transfer sends 20 kg south and a stock count records 71 kg against a plan of 72 kg. **Shipping carton** under **Supplies** also appears in the report when its stock is zero.

Open **Warehouse → Documents → Minimum stock levels** to see the threshold document for **North warehouse**. Each line sets a minimum for one SKU, effective from the document date. The pack revises thresholds three times for 75% of its SKUs at each warehouse. An explicit zero represents purchasing on demand. The daily information register keeps the history. Reposting replaces that document’s entries. Cancelling its posting makes the previous threshold effective again.

In **SKU stock → Pantry**, **Rolled oats** has 71 kg against a minimum of 80. Only its **Stock** cell is highlighted. **Black tea** has 24 boxes against a minimum of 24. A blank **Minimum stock** means no threshold was set for that warehouse and item. Open **All actions → Configure list… → Conditional appearance** and edit **Below minimum stock** to inspect the two-field comparison and the named style. [Author a list appearance rule](source-authoring.md#format-list-rows-and-individual-fields)

Double-click a SKU to open its catalog card, or use **Create** and **Create group** to add an item or folder. When a page contains only folders, the report reads the catalog. For items it also reads the latest minimums and balances for the selected warehouse. Posting a warehouse document updates the totals for the affected warehouse and SKU pairs. The stock column reads those stored totals through `demo_sku_stock.balance(, warehouse$ = &warehouse)`. When a query asks for stock at a specific time, or access rules hide individual movements within a pair, the platform calculates the balance from the movements the user can read.

Under **Warehouse → Documents**, open **Goods receipts**, **Goods expenses**, **Transfers between warehouses** or **Warehouse audits**. Each journal creates its own document type. Select a warehouse, enter the SKUs and quantities, and choose **Post** or **Post and close**. **Stock movements** shows each entry with its source document. A transfer issues stock at the source and receives the same quantity at the destination. Editing a posted document replaces its movements. **Cancel posting** removes those movements.

On desktop, choose **Add row**, select an SKU and enter **Quantity** in the same row. Choose **Maximize form** next to the close button to give the lines more space. The footer shows the sum after you accept the quantity. In a warehouse audit it shows separate totals for **Quantity plan** and **Quantity fact**. On a phone, **Add row** opens the line editor. [Table input and footer example](source-authoring.md#edit-table-rows-and-show-totals)

The standard document number `code$` is a string. Leave it blank to allocate a warehouse prefix plus six digits at save, or enter a unique number. Transfers use the `TBW` series. **Save** keeps the current posting state.

In a warehouse document journal, open **All actions → Group by** and choose **Posted** to separate posted documents from drafts. Receipts, expenses, audits and minimum stock levels also offer **Warehouse**. Transfers offer **From warehouse** and **To warehouse** independently. The number, date and warehouse headers support sorting. To find documents marked for deletion, use the cell's quick filter. Choose **Flat list** to return to individual documents. [Configure grouping and sorting by field](source-authoring.md#choose-which-fields-a-list-can-group-or-sort)

In **Goods receipts** or **Transfers between warehouses**, right-click a warehouse cell and choose **Filter** to show documents for that warehouse. Remove the chip to restore the journal. On a phone, tap the cell and then **⋮** on its row. Check several documents to see the posting and deletion commands your account can run. In a warehouse journal, **Copy links** copies a link to each selected document when the site's link commands are enabled.

Choose **Print** in a warehouse journal or a saved document to open its note. Check several rows to print them together. In **SKU stock**, choose **Print SKU stock** to explore the category groups, open an item from its quantity report, or download a workbook. [Author a spreadsheet and print template](spreadsheet-documents.md)

To count a warehouse, start a new **Warehouse audit**, choose the warehouse and select **Fill quantity plan**. The plan lists items with a nonzero balance. Enter **Quantity fact** for each item, including zero for an item you did not find. Posting records the difference between fact and plan, and closes earlier movements for that warehouse. Refilling the plan keeps counts already entered.

Under **Warehouse → Catalogs → Items (SKUs)**, open **Rolled oats** to see an ingredient with a shelf life of 180 days. **Black tea** is a product with country of origin **India** and organic certification selected. To add a field, create a definition in **Item properties** and assign it under **Properties by item kind**. It then appears on items of that kind. **Item kinds**, **Units of measure** and **Warehouses** are editable catalogs.

In **Warehouse access**, an administrator can grant catalog editing and document editing independently. Enter an account email for an individual grant. To share permissions, select **Access group**, name the group and add accounts to **Group members**. [Original warehouse walkthrough](https://www.youtube.com/watch?v=gchmk6z5qsQ)

## Attach a file to a warehouse record

Open a saved goods receipt, expense, transfer, audit or minimum stock document. **Lines** opens first. On **Attachments**, choose **Attach file**, select a file and save the attachment. Select its row to open or delete it. A new document gains the tab after its first save. SKU cards also have **Go to → Attachments**.

In **Goods receipts**, open **NTH000001** and download the PDF receiving note. Its period was closed by the audit **NTH000003**. Open that audit to preview the stock count image. On the initial dataset it also accepts uploads. Once a later inventory has closed its period, use the latest posted audit of the same warehouse to try adding or deleting a file. The **TBW000002** transfer manifest is visible to the West perspective. East and guest visitors see only files whose owners they can read. Editing and deleting a file require write access to its owner, including both warehouses for a transfer.

## Add an SKU characteristic

In **Warehouse → Catalogs → Item properties**, define a property and its type. Assign it to an item kind under **Properties by item kind**. Reopen an SKU of that kind, enter a value, save and reopen the card. Compare the Shelf life of an Ingredient with the Country of origin and Organic certification of a Finished product.

## Edit a form caption

For source edits, use the local development configurator and Vite site. [IDE and frontend setup](operations.md#run-java-from-an-ide)

1. In the canonical demo Home, find `<Welcome$ markdown$ title$="# Explore the TypeSer warehouse"/>` in `FormJSX` and change the caption to `# My first TypeSer change`. The leading `#` makes this the page heading. [Open the source](../solutions.demo/demo_typeser/forms/demo_home.tsx)
2. Reload the demo configurator, open **Metadata** and choose **Save Sites** from the clean tree. The generated app Home now contains the new caption. [Generated Home](../solutions.demo/demo_typeser/sites/app$/forms/demo_home.tsx)
3. Reload the running dev application's Home to see **My first TypeSer change**. To undo the exercise, restore the canonical caption and regenerate the site.

This changes presentation only. Model changes follow the separate **Save to TS → Save Sites → Save to PG** workflow. [Source blocks and publication](source-authoring.md)

## Requests and the integration site

In **Requests**, create a draft and choose **Fill example / Repeat**. The guide fills the title and status through the controls. **Stop** leaves the current edits in the draft. **Save** submits it. From Home, choose **Open Integration / MCP ↗** to open the other site. It has a standard Requests editor and its own sign-in. Choose **Open application site** to return to the workspace registered in that environment. [Trace a request save](engineering-tour.md) · [MCP operations](integrations.md)

## Warehouse Portal

On the local dev registry, the [Warehouse Portal](http://localhost:15341/home) shows balances, documents and movements for the warehouses visible to the session. A fresh database starts with North and South open to guests. Loading the optional warehouse pack adds three public warehouses. Sign in and open either manager link to include West cold storage or East transit hub. West can follow the North-to-West transfer. East can inspect its own inventory count. Choose **Print stock** for the selected warehouse.

The [public standard workspace](http://localhost:15351/home) uses the same site projection as the [corporate workspace](http://localhost:15321/home). The manager comparison links use the public channel because both demo managers have ordinary visitor accounts. A signed-in corporate account can launch either public perspective from Home.
