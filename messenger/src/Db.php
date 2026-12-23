<?php
// SQLite connection + automatic migrations (database/migrations/*.sql, applied in order once).
function db(): PDO {
    static $db = null;
    if ($db) return $db;
    $path = cfg('db_path');
    if (!is_dir(dirname($path))) mkdir(dirname($path), 0700, true);
    $db = new PDO('sqlite:' . $path);
    $db->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    $db->exec('pragma busy_timeout=5000');
    $db->exec('pragma journal_mode=WAL');
    $files = glob(MSG_ROOT . '/database/migrations/*.sql');
    sort($files);
    $v = (int)$db->query('pragma user_version')->fetchColumn();
    for ($i = $v; $i < count($files); $i++) {
        $db->exec('begin immediate');
        try {
            // Another request may have completed this migration while we waited.
            if ((int)$db->query('pragma user_version')->fetchColumn() <= $i) {
                $db->exec(file_get_contents($files[$i]));
                $db->exec('pragma user_version=' . ($i + 1));
            }
            $db->exec('commit');
        } catch (Throwable $e) { $db->exec('rollback'); throw $e; }
    }
    return $db;
}
function q(string $sql, array $p = []): PDOStatement {
    $s = db()->prepare($sql);
    $s->execute($p);
    return $s;
}
