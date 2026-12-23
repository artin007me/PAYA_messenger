<?php
define('MSG_ROOT', dirname(__DIR__));
$GLOBALS['cfg'] = require MSG_ROOT . '/config/config.php';
function cfg(string $k) { return $GLOBALS['cfg'][$k]; }
function log_error($m): void {
    $d = MSG_ROOT . '/storage/logs';
    if (!is_dir($d)) @mkdir($d, 0700, true);
    @file_put_contents($d . '/' . date('Y-m-d') . '.log', date('c') . ' ' . $m . "\n", FILE_APPEND);
}
set_exception_handler(function ($e) {
    log_error($e);
    http_response_code(500);
    echo '{"error":"server"}';
});
require __DIR__ . '/Db.php';
require __DIR__ . '/Chat.php';
require __DIR__ . '/Groups.php';
require __DIR__ . '/Media.php';
require __DIR__ . '/Features.php';
require __DIR__ . '/WebPush.php';
require __DIR__ . '/Android.php';
require __DIR__ . '/Actions.php';
