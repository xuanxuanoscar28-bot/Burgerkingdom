# Burger Kingdom

Burger Kingdom is a PHP/MySQL-backed local web app with a simulated checkout. Run it through XAMPP/Apache; opening the HTML files directly or using Live Server will not run the PHP APIs.

## Menu catalogue
`Menu.html` lists products across burgers, sides, drinks and desserts. Administrators manage product details in `manage-menu.html` and live Top Selling controls in `manage-top-selling.html`. When adding a product, admins can drag and drop or browse for an optional JPG, PNG or WebP photo up to 5 MB. Editing a product leaves its photo unchanged, and deleting a product does not delete its photo file. Homepage Top Selling ranks products by paid order quantities; admin visibility and pin overrides do not change product photos.

## Demo accounts (Account page, click to fill)
| Role | Email | Password |
|---|---|---|
| Customer | customer@example.com | Customer@123 |
| Staff | staff@burgerkingdom.com | Staff@123 |
| Admin | admin@burgerkingdom.com | Admin@123 |
"Reset demo data" on the Account page restores the sample data.

## Start the app and set up MySQL

1. Start Apache and MySQL from the XAMPP Control Panel.
2. In PowerShell, create the database tables and seed the demo accounts:

   ```powershell
   & 'C:\xampp\php\php.exe' 'C:\xampp\htdocs\BurgerKingdom 1.0\BurgerKingdom 1.0\BurgerKingdom\api\setup.php'
   ```

3. Open `http://localhost/BurgerKingdom%201.0/BurgerKingdom%201.0/BurgerKingdom/` in a browser.

The default database settings are `localhost:3306`, database `burger_kingdom`, user `root`, and a blank password. Set `BK_DB_HOST`, `BK_DB_PORT`, `BK_DB_NAME`, `BK_DB_USER`, and `BK_DB_PASSWORD` in the PHP/Apache environment before running setup if your MySQL credentials differ. Run setup again after schema changes; it preserves existing orders and is safe to repeat.

## Customer password reset by email

The Account page sends customer password-reset OTPs through an authenticated SMTP server. Configure these variables in the environment used by Apache, then restart Apache:

- `BK_APP_SECRET`: at least 32 random characters used to protect reset records. Generate one with `& 'C:\xampp\php\php.exe' -r "echo bin2hex(random_bytes(32)), PHP_EOL;"`.
- `BK_SMTP_HOST`, `BK_SMTP_PORT`, `BK_SMTP_USERNAME`, and `BK_SMTP_PASSWORD`: your SMTP server and account credentials.
- `BK_SMTP_ENCRYPTION`: `tls` for STARTTLS (commonly port 587) or `ssl` for implicit TLS (commonly port 465).
- `BK_SMTP_FROM_EMAIL`: verified sender address for reset messages.

Do not put SMTP credentials or the application secret in source control. Run `api/setup.php` after updating the schema. Reset codes are valid for 10 minutes, can be used once, and are rate-limited; the API does not reveal whether an email belongs to an account.

Existing MySQL orders with a paid status are added to the payment ledger once, using their recorded paid time. Browser `localStorage` demo orders and payments are not imported. New simulated checkouts are saved as MySQL orders and payments and mirrored locally for the customer demo.

## Automatic daily sales reports

Daily reports use `Asia/Kuala_Lumpur` business dates. The worker creates one immutable snapshot for each completed date (including zero-sales days); a unique business-date key and MySQL lock make retries safe. The Sales Report page also generates any missing dates when staff opens it.

To run the worker manually:

```powershell
& 'C:\xampp\php\php.exe' 'C:\xampp\htdocs\BurgerKingdom 1.0\BurgerKingdom 1.0\BurgerKingdom\api\generate_daily_reports.php'
```

To enable the Windows midnight and startup schedule:

1. Set Windows to a UTC+08:00 time zone such as Kuala Lumpur/Singapore. In an elevated PowerShell window, run `Set-TimeZone -Id 'Singapore Standard Time'` if needed.
2. Keep XAMPP's MySQL service available at startup. The scheduled runner waits for MySQL before generating reports.
3. Run this from PowerShell to register **Burger Kingdom Daily Sales Reports** for midnight and Windows startup:

   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File 'C:\xampp\htdocs\BurgerKingdom 1.0\BurgerKingdom 1.0\BurgerKingdom\api\install_daily_task.ps1'
   ```

The task runs as the current Windows user, starts when a scheduled run was missed, and retries if MySQL is not ready yet. Sign in after a reboot if the task is configured for the interactive user. To check or run it manually, use `Get-ScheduledTask -TaskName 'Burger Kingdom Daily Sales Reports'` and `Start-ScheduledTask -TaskName 'Burger Kingdom Daily Sales Reports'`.

## Modules
| Module | Customer page | Staff/Admin page | Script |
|---|---|---|---|
| Staff Dashboard | — | manage-dashboard.html | dashboard.js / store.js |
| Sales Reports | — | manage-reports.html | reports.js / store.js |
| Customer Profile Management | account.html | account.html | account.js / store.js |
| Payment & Billing | account.html | manage-billing.html | billing.js / store.js |
| Promotion & Offers | promotions.html | manage-promotions.html | promotions.js |
| Menu Management | Menu.html | manage-menu.html (admin only) | manage-menu.js |
| Top Selling | index.html | manage-top-selling.html (admin only) | manage-top-selling.js |
| Review & Feedback | feedback.html | manage-feedback.html | feedback.js |
| Purchase Reward | rewards.html | manage-rewards.html | rewards.js |
Supporting: cart.html/cart.js (checkout), account.html/account.js (login), store.js (shared data), ui.js (messages/validation).

Checkout offers Credit / Debit Card and E-Wallet choices. Saved cards and e-wallets from the customer profile appear as individual radio choices. Customers can also choose a different card and optionally save it to their profile for future checkouts. Only the masked last four digits are retained; full card numbers and CVVs are not saved.
Checkout supports delivery using a saved customer-profile address; customers without an address can add one from checkout before placing the order.
Sales Reports calculates paid sales, paid orders, and item quantities from MySQL payments and order items. Automatic daily reports and custom report snapshots are stored in MySQL; custom report snapshots retain their figures if later orders or menu prices change.

## How the modules share data
- Promotions -> Menu page (discount ribbons), Cart (BK.pricing.compute), Orders (usage counter)
- Orders -> Rewards (points = 1 per RM1 x tier multiplier; vouchers are burned)
- Feedback -> Rewards (+20 accepted once per review) and Orders (attach an order)
- Rewards -> Cart (voucher = free item) and Menu (food/drink rewards link to a menu item)

## Roles
Customer: use public pages. Staff and Admin: create/edit/manage promotions, review feedback, and verify vouchers. Promotion deletion is limited in the UI to unpublished drafts with no redemptions or order references; other promotions retain history through deactivation or archiving.

## Promotion and payment limitations
Checkout is simulated: it does not contact a payment gateway, and the simulated payment is recorded as paid immediately. Card details are not sent to a provider; if the customer opts to save a card, only its masked last four digits are retained. Staff session checks protect PHP transaction and sales-report APIs. Other demo modules may still use browser `localStorage` and client-side role checks; do not treat them as production authorization or use simulated payments for real transactions.

## Entities (for ERD / data dictionary)
users, promotions, promotion components (inside promotions), feedback, rewards, redemptions (vouchers),
ledger (points transactions), orders (with order lines, applied discounts). See store.js seedAll() for fields.

PHP account passwords are hashed with `password_hash`; secure the XAMPP host and replace the seeded demo passwords before using the app beyond local testing.
