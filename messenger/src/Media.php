<?php
function run_media_action(string $a,array $in,array $me): void {
    $id=(int)$me['id'];
    if ($a==='upload') {
        $max=(int)cfg('max_upload_bytes');
        $f=$_FILES['file']??null;
        if (!is_array($f)||($f['error']??null)!==UPLOAD_ERR_OK) {
            $overLimit=in_array($f['error']??null,[UPLOAD_ERR_INI_SIZE,UPLOAD_ERR_FORM_SIZE],true);
            out(['error'=>'upload_limit','max_bytes'=>$max],$overLimit?413:400);
        }
        if ((int)$f['size']<1||(int)$f['size']>$max) out(['error'=>'upload_limit','max_bytes'=>$max],413);
        $mime=(new finfo(FILEINFO_MIME_TYPE))->file($f['tmp_name'])?:'application/octet-stream';
        $kind=in_array($mime,['image/jpeg','image/png','image/webp','image/gif'],true)?'image':(in_array($mime,['video/mp4','video/webm'],true)?'video':(strpos($mime,'audio/')===0?'audio':'file'));
        $duration=0;
        $waveform=[];
        if (($in['voice']??'')==='1') {
            $voiceTypes=[
                'audio/webm'=>'audio/webm','video/webm'=>'audio/webm',
                'audio/ogg'=>'audio/ogg','application/ogg'=>'audio/ogg','audio/opus'=>'audio/ogg',
                'audio/mp4'=>'audio/mp4','video/mp4'=>'audio/mp4','application/mp4'=>'audio/mp4',
                'audio/x-m4a'=>'audio/mp4','audio/mpeg'=>'audio/mpeg',
                'audio/wav'=>'audio/wav','audio/x-wav'=>'audio/wav',
            ];
            if (!isset($voiceTypes[$mime])) out(['error'=>'voice_format'],415);
            $kind='voice';
            $mime=$voiceTypes[$mime];
            $duration=max(0,min(120000,(int)($in['duration_ms']??0)));
            $data=$in['waveform']??'';
            $peaks=is_string($data)&&strlen($data)<=250?json_decode($data,true):null;
            if (is_array($peaks)&&array_is_list($peaks)&&count($peaks)===36) {
                foreach ($peaks as $peak) {
                    if (!is_int($peak)||$peak<0||$peak>100) {$waveform=[];break;}
                    $waveform[]=$peak;
                }
            }
        }
        $dir=MSG_ROOT.'/storage/media';if (!is_dir($dir)&&!mkdir($dir,0700,true)) out(['error'=>'storage'],500);
        $path=bin2hex(random_bytes(24));
        if (!move_uploaded_file($f['tmp_name'],$dir.'/'.$path)) out(['error'=>'storage'],500);
        chmod($dir.'/'.$path,0600);
        $name=mb_substr(basename(str_replace('\\','/',(string)$f['name'])),0,180);
        q('insert into media(owner_id,path,mime,name,size,kind,created,duration_ms,waveform) values(?,?,?,?,?,?,?,?,?)',
            [$id,$path,$mime,$name,(int)$f['size'],$kind,time(),$duration,json_encode($waveform)]);
        out(['media'=>['id'=>(int)db()->lastInsertId(),'name'=>$name,'mime'=>$mime,'kind'=>$kind,'size'=>(int)$f['size'],
            'duration_ms'=>$duration,'waveform'=>$waveform]]);
    }
    if ($a==='media') {
        $mid=(int)($in['id']??0);$media=q('select * from media where id=?',[$mid])->fetch(PDO::FETCH_ASSOC);
        if (!$media || (int)$media['deleted_at']) out(['error'=>'media_missing'],404);
        if ((int)$media['owner_id']!==$id) {
            $sql='select m.* from messages m left join chat_state s on s.user_id=? and s.peer_id=case when m.receiver_id<0 then m.receiver_id when m.sender_id=? then m.receiver_id else m.sender_id end where m.media_id=? and (m.sender_id=? and m.receiver_id>0 or m.receiver_id=? or m.receiver_id in(select -group_id from group_members where user_id=?)) and m.id>coalesce(s.cleared_upto,0) and (m.expires_at=0 or m.expires_at>?) and not exists(select 1 from hidden_messages h where h.user_id=? and h.message_id=m.id) limit 1';
            if (!q($sql,[$id,$id,$mid,$id,$id,$id,time(),$id])->fetch()) out(['error'=>'forbidden'],403);
        }
        $file=MSG_ROOT.'/storage/media/'.$media['path'];if(!is_file($file))out(['error'=>'media_missing'],404);
        header('Content-Type: application/octet-stream');header('X-Content-Type-Options: nosniff');header('Cache-Control: private, no-store');
        header('Content-Disposition: attachment; filename="download"');header('Content-Length: '.filesize($file));readfile($file);exit;
    }
}

function purge_deleted_media(array $media): bool {
    if (!(int)$media['deleted_at']) return false;
    if ((int)$media['purged_at']) return true;
    if (!preg_match('/\A[0-9a-f]{48}\z/D',(string)$media['path'])) {
        log_error('Invalid stored attachment path for media #'.(int)$media['id']);
        return false;
    }
    $path=MSG_ROOT.'/storage/media/'.$media['path'];
    if (is_file($path) && !@unlink($path)) {
        clearstatcache(true,$path);
        if (is_file($path)) {
            log_error('Unable to remove attachment from disk for media #'.(int)$media['id']);
            return false;
        }
    }
    q('update media set purged_at=? where id=? and deleted_at>0 and purged_at=0',[time(),$media['id']]);
    return true;
}
