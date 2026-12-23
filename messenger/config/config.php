<?php
return [
    'db_path'            => dirname(__DIR__) . '/storage/data/chat.db',
    'max_upload_bytes'    => 20 * 1024 * 1024,
    'max_message_length' => 4000,
    'sync_page_size'     => 500,
    'log_retention_days' => 30,
];
