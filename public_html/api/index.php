<?php
// Public API entry point. All real logic lives in the private "messenger" folder (outside public_html).
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

// Find the private folder: env var, then next to public_html (works on XAMPP subfolders), then next to document root (cPanel).
$candidates = array_filter([
    getenv('MESSENGER_PRIVATE'),
    dirname(__DIR__, 2) . '/messenger',
    dirname($_SERVER['DOCUMENT_ROOT']) . '/messenger',
]);
$private = null;
foreach ($candidates as $c) {
    if (is_file($c . '/src/bootstrap.php')) { $private = $c; break; }
}
if (!$private) { http_response_code(500); echo '{"error":"private folder not found"}'; exit; }

require $private . '/src/bootstrap.php';
$in = !empty($_POST) ? $_POST : (json_decode(file_get_contents('php://input'), true) ?: []);
if (($_GET['a'] ?? '') === 'upload' && empty($_POST) && !empty($_SERVER['CONTENT_LENGTH'])) out(['error'=>'upload_limit','max_bytes'=>(int)cfg('max_upload_bytes')],413);
run_action((string)($_GET['a'] ?? ''), $in);
