<?php
// Cron (e.g. daily): php /home/USER/messenger/bin/cleanup.php
if (PHP_SAPI !== 'cli') exit;
require dirname(__DIR__) . '/src/bootstrap.php';
$cut = time() - cfg('log_retention_days') * 86400;
foreach (glob(MSG_ROOT . '/storage/{logs,tmp}/*', GLOB_BRACE) as $f)
    if (is_file($f) && basename($f) !== '.gitkeep' && filemtime($f) < $cut) unlink($f);
expire_messages();
// Mark unreferenced uploads before touching the files so a concurrent send cannot attach them.
$now=time();
q('update media set deleted_at=? where deleted_at=0 and created<?
    and not exists(select 1 from messages where messages.media_id=media.id)',[$now,$now-86400]);
foreach (q('select id,path,deleted_at,purged_at from media where deleted_at>0 and purged_at=0')->fetchAll(PDO::FETCH_ASSOC) as $media) {
    purge_deleted_media($media);
}
q('delete from admin_login_limits where window_at<?',[time()-86400]);
db()->exec('vacuum');
echo "done\n";
