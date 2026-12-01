# Runo Farms catalogue and hampers

The GitHub Pages storefront uses the dedicated Ruono Farms Supabase project for commerce. The standalone Node.js 24 server with SQLite remains available for local development and same-origin deployments.

## Supabase release

Apply the SQL files in `supabase/migrations` in order. The second file seeds the verified catalogue and retains any existing admin edits. The Data API tables use row-level security without client policies, and only the server role can call the database routines. Deploy the Edge Function using the Supabase CLI against project `vfdhiovzzuaaqnsaithj`. The function checks its admin bearer credential itself and accepts browser calls from the GitHub Pages origin.

Set a unique random `RUNO_ADMIN_TOKEN` of at least 32 characters in the Edge Functions secret manager. The service-role key is supplied by Supabase and is used only from the function. Verify catalogue access, admin authorization, order tracking privacy, stock and order workflows before opening checkout. Keep `RUNO_ORDERS_ENABLED` unset until the approved payment and fulfillment process, real inventory, and any offered hamper configurations are in place. Set it to `true` to accept orders. Unset it to close checkout while preserving catalogue, tracking and admin access.

Apply schema and deploy the function before releasing the GitHub Pages changes. Test the live public catalogue and confirmed CORS origin after deployment. On checkout closure, already placed orders and their inventory reservations remain available to staff.

## Run and test

Set `RUNO_DATABASE` to a file on a private, persistent volume outside the repository. Set `RUNO_ADMIN_TOKEN` in the hosting secret manager to a unique randomly generated secret of at least 32 characters. Start with `node runo-server.mjs`. Serve the server and frontend on the same origin. For production, set `NODE_ENV=production` and `RUNO_PUBLIC_ORIGIN` to the exact HTTPS origin without a trailing slash, then terminate TLS at a trusted reverse proxy. Preserve the SQLite volume across releases. This application uses a single writable SQLite database and should be deployed with one primary instance. Set an edge rate limit for checkout if a shared reverse proxy obscures client IPs.

Run `node --test *.test.mjs`. Test fixtures are synthetic and are never loaded by the app.

## Catalogue and stock

Open `/admin.html` and use the deployment's admin token. A new database and the static storefront start with the 11 supplied Ruono categories and Runo Specials. The source contains 89 products and 270 offer entries, including four without a listed price and the cashew bulk rate. Saleable products require confirmed stock. Hampers, baskets, packaging and delivery charges start empty until staff configure them.

The catalogue editor supports item-level changes and a consolidated JSON import. For an existing database, use `node catalogue-build.mjs --json > runo-import.json` to generate the import, then review and preserve any admin catalogue or stock adjustments in the dashboard before saving. The source is `kadiri-2026-11-30.txt`. Run `node catalogue-build.mjs --check` to verify the bundled data matches it. Provide `categories`, `products`, `baskets`, `packaging`, `hampers` and `delivery` arrays. Use a stable ID, display name, and active switch on saleable entries. Put the original pack size or quantity in each variant's `packSize`, the exact commercial price in integer `priceKobo` and confirmed stock in `stock`. Leave stock null when unknown and the price blank for enquiry-only variants. The cashew offer charges ₦8,500 per bottle below 10 and ₦8,000 per bottle from 10, against the same inventory SKU. Each variant ID is globally unique. The import editor adds the fixed Runo Specials entry if omitted. Verify the source rows before saving the batch. Saving uses revision checks to avoid overwriting changes made by checkout or other administrators.

Under **Ready-made hampers**, add a hamper with a unique ID, name, price, collection and optional photo and description. Choose each product and pack size from the catalogue and enter the quantity to pack. Mark the hamper available and save the catalogue. Customers can order the hamper when its component products are published, priced and in stock.

For **Build your own hamper**, create a basket with a capacity, a price, compatible storage classes and a mixed-storage setting. Add packaging and select its compatible basket sizes. Under **Products**, confirm stock and assign capacity units and a storage class to each variant shoppers can add. Save the catalogue. Customers see eligible, priced, in-stock variants for the chosen basket, and the server rechecks availability and price when they add the hamper and place the order.

Both hamper types use component inventory. Variants with open orders can be made inactive and must stay in inventory until the orders close.

## Checkout and fulfillment

Customers review a server-calculated quote before placing an order. The server revalidates price, configuration and stock and reserves component inventory in a single transaction. Existing order requests replay safely. Cancelling an order returns its reserved stock once. The dashboard displays the recipient information and component packing lists. Tracking exposes the status and total to holders of the random order reference only.

Orders start pending confirmation. There is no payment provider or bank-transfer verification configured in this batch. Confirm the approved payment and fulfillment process before accepting public orders. Existing account and dispatch screens remain previews. Keep customer and gift details within the order system, and restrict access to the database and any backups.
