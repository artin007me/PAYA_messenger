# PAYA Messenger

A PHP and SQLite messenger with a web interface and administration dashboard.

## Setup

Use PHP 8.2+ with PDO SQLite, mbstring, fileinfo and OpenSSL. Install push dependencies with `composer install --no-dev` inside `messenger/push`. Serve only `public_html` as the document root over HTTPS. Keep `messenger` outside the public document root and writable storage restricted to the application account.

The SQLite database is created and migrated automatically. This repository contains schema migrations only. It contains no production database, uploaded media, sessions, logs or credentials.

Configure admin access using `PAYA_ADMIN_USERNAME` and `PAYA_ADMIN_PASSWORD_HASH` environment variables. Generate a password hash with PHP's `password_hash`. Alternatively, use the untracked `messenger/config/admin.local.php` on the server. Keep Firebase service-account credentials outside the web root and set `PAYA_FCM_CREDENTIALS` to their path. Never commit secrets.

Run the isolated API self-test with `php messenger/bin/self-test.php`. Schedule `php messenger/bin/cleanup.php` for cleanup.
