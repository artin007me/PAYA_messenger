<?php
// Authorization and storage rules shared by every message and media action.
const PROFILE_PRIVACY_KEYS=['privacy_last_seen','privacy_avatar','privacy_bio','privacy_invites','privacy_phone_find'];
const PROFILE_AUDIENCES=['everyone','contacts','nobody'];

function user_preferences(int $user): array {
    return json_decode(q('select data from user_settings where user_id=?',[$user])->fetchColumn()?:'{}',true)?:[];
}

function privacy_audience(array $preferences,string $key): string {
    $value=$preferences[$key]??null;
    if (in_array($value,PROFILE_AUDIENCES,true)) return $value;
    if ($key==='privacy_phone_find') return 'contacts';
    return $key==='privacy_last_seen'&&!empty($preferences['hide_online'])?'nobody':'everyone';
}

function audience_allows(string $audience,bool $isContact): bool {
    return $audience==='everyone'||($audience==='contacts'&&$isContact);
}

function has_user_contact(int $owner,int $other): bool {
    return (bool)q('select 1 from contacts where user_id=? and peer_id=?',[$owner,$other])->fetchColumn();
}

function check_group_invitation(int $inviter,int $invitee): void {
    if ($inviter===$invitee) return;
    $audience=privacy_audience(user_preferences($invitee),'privacy_invites');
    $isContact=$audience==='contacts'&&has_user_contact($invitee,$inviter);
    if (!audience_allows($audience,$isContact)) out(['error'=>'invite_privacy'],403);
}

function profile(array $u,int $viewer): array {
    $owner=(int)$u['id'];
    $own=$viewer===$owner;
    $s=user_preferences($owner);
    $avatar=privacy_audience($s,'privacy_avatar');
    $bio=privacy_audience($s,'privacy_bio');
    $lastSeen=privacy_audience($s,'privacy_last_seen');
    $contact=!$own&&in_array('contacts',[$avatar,$bio,$lastSeen],true)&&has_user_contact($owner,$viewer);
    return [
        'id'=>$owner,'name'=>$u['name'],'handle'=>$u['handle'],'profile_version'=>(int)$u['profile_version'],
        'bio'=>$own||audience_allows($bio,$contact)?$u['bio']:'',
        'avatar'=>$own||audience_allows($avatar,$contact)?$u['avatar']:'',
        'last_seen'=>$own||audience_allows($lastSeen,$contact)?(int)$u['last_seen']:0,
    ];
}
function profile_avatar_image(string $avatar): ?array {
    if (strlen($avatar)>200000 || !preg_match('#^data:image/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$#D',$avatar,$photo)) {
        return null;
    }
    $decoded=base64_decode($photo[2],true);
    $image=$decoded!==false?@getimagesizefromstring($decoded):false;
    if (!$image || $image['mime']!=='image/'.$photo[1] || $image[0]<1 || $image[1]<1) return null;
    return ['bytes'=>$decoded,'mime'=>$image['mime']];
}
function validate_profile_avatar(string $avatar): string {
    if ($avatar!=='' && profile_avatar_image($avatar)===null) out(['error'=>'avatar_invalid'],400);
    return $avatar;
}
function peer_guard(int $me, int $peer, bool $write=false,?string $content=null): void {
    if ($peer<0) {
        if ($write) {
            [$group,$access]=group_access($me,-$peer);
            $send=group_send_permissions($group,$access);
            if ($content!==null?!$send[$content]:!($send['text']||$send['media'])) {
                out(['error'=>$group['kind']==='channel'?'read_only':($content==='media'?'group_media_restricted':'group_read_only')],403);
            }
        } elseif (!q('select 1 from group_members where group_id=? and user_id=?',[-$peer,$me])->fetchColumn()) {
            out(['error'=>'forbidden'],403);
        }
    } else {
        if (!q('select 1 from users where id=?',[$peer])->fetchColumn()) out(['error'=>'nouser'],404);
        if ($write && q('select 1 from blocks where (user_id=? and peer_id=?) or (user_id=? and peer_id=?)',[$me,$peer,$peer,$me])->fetchColumn()) out(['error'=>'blocked'],403);
    }
}
function peers_for(int $sender,int $receiver): array {
    if ($receiver<0) return array_map('intval',q('select user_id from group_members where group_id=?',[-$receiver])->fetchAll(PDO::FETCH_COLUMN));
    return array_values(array_unique([$sender,$receiver]));
}
function event_for(array $users,string $kind,array $data): void {
    foreach (array_unique($users) as $user) q('insert into events(user_id,kind,data,created) values(?,?,?,?)',[(int)$user,$kind,json_encode($data,JSON_UNESCAPED_UNICODE),time()]);
}
function conversation(int $me,array $m): int {return (int)$m['receiver_id']<0 ? (int)$m['receiver_id'] : ((int)$m['sender_id']===$me ? (int)$m['receiver_id'] : (int)$m['sender_id']);}
function message_row(int $id): ?array { $m=q('select * from messages where id=?',[$id])->fetch(PDO::FETCH_ASSOC);return $m ?: null; }
function visible_message(int $me,int $id): array {
    $m=message_row($id);
    if (!$m) out(['error'=>'message_missing'],404);
    if ((int)$m['receiver_id']<0) peer_guard($me,(int)$m['receiver_id']);
    elseif ((int)$m['sender_id']!==$me && (int)$m['receiver_id']!==$me) out(['error'=>'forbidden'],403);
    $peer=conversation($me,$m);
    $clear=(int)q('select cleared_upto from chat_state where user_id=? and peer_id=?',[$me,$peer])->fetchColumn();
    if ($id<=$clear || ((int)$m['expires_at']>0 && (int)$m['expires_at']<=time()) || q('select 1 from hidden_messages where user_id=? and message_id=?',[$me,$id])->fetchColumn()) out(['error'=>'message_missing'],404);
    return $m;
}
function packed_message(array $m): array {
    unset($m['client_key']);
    foreach (['id','sender_id','receiver_id','ts','edited_at','expires_at'] as $k) $m[$k]=(int)$m[$k];
    $m['reply_to']=$m['reply_to']===null ? null : (int)$m['reply_to'];
    $m['media']=null;
    if ($m['media_id']) {
        $media=q('select id,mime,name,size,kind,deleted_at,duration_ms,waveform from media where id=?',[(int)$m['media_id']])->fetch(PDO::FETCH_ASSOC);
        if ($media && (int)$media['deleted_at']) $m['media_removed']=true;
        elseif ($media) {
            unset($media['deleted_at']);
            $media['id']=(int)$media['id'];
            $media['size']=(int)$media['size'];
            if ($media['kind']==='voice') {
                $media['duration_ms']=(int)$media['duration_ms'];
                $media['waveform']=json_decode($media['waveform'],true)?:[];
            } else unset($media['duration_ms'],$media['waveform']);
            $m['media']=$media;
        }
    }
    $m['reactions']=array_map(static fn($r)=>['user_id'=>(int)$r['user_id'],'emoji'=>$r['emoji']],q('select user_id,emoji from reactions where message_id=?',[$m['id']])->fetchAll(PDO::FETCH_ASSOC));
    return $m;
}
function max_chat_id(int $me,int $peer): int {
    return $peer<0 ? (int)q('select max(id) from messages where receiver_id=?',[$peer])->fetchColumn() : (int)q('select max(id) from messages where (sender_id=? and receiver_id=?) or (sender_id=? and receiver_id=?)',[$me,$peer,$peer,$me])->fetchColumn();
}
function state_ensure(int $me,int $peer): void {q('insert into chat_state(user_id,peer_id) values(?,?) on conflict do nothing',[$me,$peer]);}
function erase_messages(array $messages): void {
    if (!$messages) return;
    $byUser=[];
    foreach ($messages as $m) {
        foreach (peers_for((int)$m['sender_id'],(int)$m['receiver_id']) as $u) $byUser[$u][]=(int)$m['id'];
        q('delete from reactions where message_id=?',[$m['id']]);
        q('delete from hidden_messages where message_id=?',[$m['id']]);
        if ((int)$m['receiver_id']<0) q('update chat_groups set shared_pin=0 where id=? and shared_pin=?',[-(int)$m['receiver_id'],$m['id']]);
        q('delete from messages where id=?',[$m['id']]);
    }
    foreach ($byUser as $user=>$ids) event_for([(int)$user],'delete',['ids'=>$ids]);
}
function expire_messages(): void {
    // Invoked by sync and by cron, so expired messages disappear for active clients.
    $expired=q('select * from messages where expires_at>0 and expires_at<=? limit 200',[time()])->fetchAll(PDO::FETCH_ASSOC);
    if ($expired) {db()->beginTransaction();try {erase_messages($expired);db()->commit();}catch(Throwable $e){db()->rollBack();throw $e;}}
}
function send_message(int $me,int $to,string $text,?int $mediaId=null,?int $reply=null,?string $forward=null,?string $clientKey=null): array {
    if ($clientKey!==null) {
        $sent=q('select * from messages where sender_id=? and client_key=?',[$me,$clientKey])->fetch(PDO::FETCH_ASSOC);
        if ($sent) {
            if ((int)$sent['receiver_id']!==$to||(int)$sent['media_id']!==($mediaId??0)) out(['error'=>'invalid'],400);
            return packed_message($sent);
        }
    }
    peer_guard($me,$to,true,$mediaId?'media':'text');
    $text=trim($text);
    if (($text==='' && !$mediaId) || mb_strlen($text)>(int)cfg('max_message_length')) out(['error'=>'invalid'],400);
    if ($reply) { $r=visible_message($me,$reply);if (conversation($me,$r)!==$to) out(['error'=>'invalid_reply'],400); }
    $a=$to<0?$to:min($me,$to);$b=$to<0?0:max($me,$to);
    $ttl=(int)q('select seconds from chat_timers where peer_a=? and peer_b=?',[$a,$b])->fetchColumn();
    $now=time();
    $insert=q('insert into messages(sender_id,receiver_id,text,ts,media_id,reply_to,forwarded_from,expires_at,client_key)
        select ?,?,?,?,?,?,?,?,? where cast(? as integer)=0 or exists(select 1 from media where id=? and deleted_at=0)',
        [$me,$to,$text,$now,$mediaId,$reply,$forward,$ttl ? $now+$ttl : 0,$clientKey,$mediaId??0,$mediaId]);
    if (!$insert->rowCount()) out(['error'=>'media_missing'],404);
    $id=(int)db()->lastInsertId();
    foreach (peers_for($me,$to) as $u) {
        $p=$to<0?$to:($u===$me?$to:$me);state_ensure($u,$p);
        q('update chat_state set deleted=0,archived=case when muted_until>? then archived else 0 end where user_id=? and peer_id=?',[$now,$u,$p]);
    }
    q('delete from typing where user_id=? and peer_id=?',[$me,$to]);
    if ($me!==$to) schedule_message_push($id);
    return packed_message(message_row($id));
}
