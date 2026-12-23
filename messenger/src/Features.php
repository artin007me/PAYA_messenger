<?php
function run_chat_action(string $a,array $in,array $me): void {
    $id=(int)$me['id']; $peer=(int)($in['peer']??0);
    run_group_management($a,$id,$in);
    if ($a==='settings') {
        $allowed=array_merge(['theme','font_size','wallpaper','notifications','sound','hide_online'],PROFILE_PRIVACY_KEYS);
        $changes=[];
        foreach ($allowed as $key) if (array_key_exists($key,$in)) {
            $value=$in[$key];
            if ($key==='theme') {
                if (!in_array($value,['dark','light','system'],true)) out(['error'=>'invalid'],400);
            } elseif (in_array($key,PROFILE_PRIVACY_KEYS,true)) {
                if (!in_array($value,PROFILE_AUDIENCES,true)) out(['error'=>'invalid'],400);
            } elseif ($key==='font_size') {
                $value=max(13,min(22,(int)$value));
            } else $value=(bool)$value;
            $changes[$key]=$value;
        }
        if (isset($changes['privacy_last_seen'])) {
            $changes['hide_online']=$changes['privacy_last_seen']!=='everyone';
        } elseif (array_key_exists('hide_online',$changes)) {
            $changes['privacy_last_seen']=$changes['hide_online']?'nobody':'everyone';
        }
        $db=db();
        $db->exec('begin immediate');
        try {
            $data=array_replace(user_preferences($id),$changes);
            q('insert into user_settings(user_id,data) values(?,?) on conflict(user_id) do update set data=excluded.data',
                [$id,json_encode($data)]);
            $db->exec('commit');
        } catch (Throwable $e) {
            $db->exec('rollback');
            throw $e;
        }
        out(['settings'=>$data]);
    }
    if ($a==='search_users') {
        $query=strtolower(ltrim(trim((string)($in['query']??'')),'@'));
        if (preg_match('/\A[+(0-9۰-۹٠-٩][0-9۰-۹٠-٩\s().+-]*\z/u',$query)) {
            $number=norm_phone($query);
            if (!preg_match('/\A\d{10,15}\z/',$number)) out(['users'=>[]]);
            check_phone_lookup_limit($id);
            $target=q('select * from users where phone=? and id<>?',[$number,$id])->fetch(PDO::FETCH_ASSOC);
            if (!$target) out(['users'=>[]]);
            $targetId=(int)$target['id'];
            $audience=privacy_audience(user_preferences($targetId),'privacy_phone_find');
            $contact=$audience==='contacts'&&has_user_contact($targetId,$id);
            $blocked=q('select 1 from blocks where (user_id=? and peer_id=?) or (user_id=? and peer_id=?)',[$id,$targetId,$targetId,$id])->fetchColumn();
            out(['users'=>!$blocked&&audience_allows($audience,$contact)?[profile($target,$id)]:[]]);
        }
        $rows=$query===''?[]:q("select * from users where handle like ? escape '\\' order by handle limit 30",[strtr($query,['\\'=>'\\\\','%'=>'\\%','_'=>'\\_']).'%'])->fetchAll(PDO::FETCH_ASSOC);
        out(['users'=>array_map(static fn(array $u)=>profile($u,$id),$rows)]);
    }
    if ($a==='contact') {
        peer_guard($id,$peer);if ($peer<1||$peer===$id) out(['error'=>'invalid'],400);
        if (!empty($in['remove'])) q('delete from contacts where user_id=? and peer_id=?',[$id,$peer]);
        else q('insert into contacts(user_id,peer_id) values(?,?) on conflict do nothing',[$id,$peer]);
        out(['ok'=>true]);
    }
    if ($a==='chat_state') {
        peer_guard($id,$peer);state_ensure($id,$peer);
        foreach (['pinned','archived','unread','muted_until'] as $key) if (array_key_exists($key,$in)) {
            $v=$key==='muted_until'?max(0,min(2147483647,(int)$in[$key])):(int)(bool)$in[$key];
            q('update chat_state set '.$key.'=? where user_id=? and peer_id=?',[$v,$id,$peer]);
        }
        out(['ok'=>true]);
    }
    if ($a==='block') {
        peer_guard($id,$peer);if ($peer<1||$peer===$id) out(['error'=>'invalid'],400);
        if (!empty($in['blocked'])) q('insert into blocks(user_id,peer_id) values(?,?) on conflict do nothing',[$id,$peer]);
        else q('delete from blocks where user_id=? and peer_id=?',[$id,$peer]);
        q('delete from typing where (user_id=? and peer_id=?) or (user_id=? and peer_id=?)',[$id,$peer,$peer,$id]);
        out(['ok'=>true]);
    }
    if ($a==='timer') {
        peer_guard($id,$peer);
        if ($peer<0) {
            [, $access]=group_access($id,-$peer);
            if (!group_can($access,'change_info')) out(['error'=>'forbidden'],403);
        }
        $seconds=(int)($in['seconds']??0);if (!in_array($seconds,[0,86400,604800,2592000],true)) out(['error'=>'invalid'],400);
        $one=$peer<0?$peer:min($id,$peer);$two=$peer<0?0:max($id,$peer);
        q('insert into chat_timers(peer_a,peer_b,seconds) values(?,?,?) on conflict(peer_a,peer_b) do update set seconds=excluded.seconds',[$one,$two,$seconds]);
        out(['ok'=>true]);
    }
    if ($a==='typing') {
        peer_guard($id,$peer,true);
        q('insert into typing(user_id,peer_id,until_ts) values(?,?,?) on conflict(user_id,peer_id) do update set until_ts=excluded.until_ts',[$id,$peer,!empty($in['active'])?time()+6:0]);out(['ok'=>true]);
    }
    if ($a==='send') {
        $mediaId=(int)($in['media_id']??0);
        $to=(int)($in['to']??0);
        $text=(string)($in['text']??'');
        $reply=((int)($in['reply_to']??0))?:null;
        $voiceKey=$in['voice_key']??null;
        $textKey=$in['text_key']??null;
        $key=$voiceKey??$textKey;
        if ($key!==null&&(!is_string($key)||!preg_match('/\A[a-f0-9]{32}\z/',$key))) out(['error'=>'invalid'],400);
        if ($textKey!==null&&($voiceKey!==null||$mediaId)) out(['error'=>'invalid'],400);
        $send=function()use($id,$to,$text,$mediaId,$reply,$key,$voiceKey) {
            if ($voiceKey!==null) {
                if (!$mediaId||!q("select 1 from media where id=? and owner_id=? and kind='voice' and deleted_at=0",[$mediaId,$id])->fetchColumn()) out(['error'=>'forbidden'],403);
            } elseif ($mediaId&&!q('select 1 from media where id=? and owner_id=? and deleted_at=0',[$mediaId,$id])->fetchColumn()) {
                out(['error'=>'forbidden'],403);
            }
            return send_message($id,$to,$text,$mediaId?:null,$reply,null,$key);
        };
        out($to<0||$key!==null?group_transaction($send):$send());
    }
    if ($a==='edit') {
        $m=visible_message($id,(int)($in['id']??0));if ((int)$m['sender_id']!==$id) out(['error'=>'forbidden'],403);
        $text=trim((string)($in['text']??''));if (($text===''&&!$m['media_id'])||mb_strlen($text)>(int)cfg('max_message_length')) out(['error'=>'invalid'],400);
        peer_guard($id,conversation($id,$m),true,$m['media_id']?'media':'text');
        db()->beginTransaction();
        q('update messages set text=?,edited_at=? where id=?',[$text,time(),$m['id']]);$updated=packed_message(message_row((int)$m['id']));
        event_for(peers_for((int)$m['sender_id'],(int)$m['receiver_id']),'update',['message'=>$updated]);db()->commit();out($updated);
    }
    if ($a==='react') {
        $m=visible_message($id,(int)($in['id']??0));$reactionPeer=conversation($id,$m);peer_guard($id,$reactionPeer,$reactionPeer>0);
        $emoji=(string)($in['emoji']??'');if (!in_array($emoji,['👍','❤️','😂','🤣','😮','😢','🔥',''],true)) out(['error'=>'invalid'],400);
        db()->beginTransaction();
        $old=q('select emoji from reactions where message_id=? and user_id=?',[$m['id'],$id])->fetchColumn();
        if ($emoji===''||$emoji===$old) q('delete from reactions where message_id=? and user_id=?',[$m['id'],$id]);
        else q('insert into reactions(message_id,user_id,emoji) values(?,?,?) on conflict(message_id,user_id) do update set emoji=excluded.emoji',[$m['id'],$id,$emoji]);
        $updated=packed_message(message_row((int)$m['id']));event_for(peers_for((int)$m['sender_id'],(int)$m['receiver_id']),'update',['message'=>$updated]);db()->commit();out($updated);
    }
    if ($a==='forward') {
        $to=(int)($in['to']??0);peer_guard($id,$to,true);
        $ids=array_values(array_unique(array_map('intval',(array)($in['ids']??[]))));if (!$ids||count($ids)>100) out(['error'=>'invalid'],400);
        $sources=[];foreach ($ids as $mid) $sources[]=visible_message($id,$mid);
        $sent=[];db()->beginTransaction();
        foreach ($sources as $m) {
            $u=q('select name,handle from users where id=?',[$m['sender_id']])->fetch(PDO::FETCH_ASSOC);
            $mediaId=$m['media_id']&&q('select 1 from media where id=? and deleted_at=0',[$m['media_id']])->fetchColumn()?(int)$m['media_id']:null;
            $sent[]=send_message($id,$to,$m['text']!==''||$mediaId?$m['text']:'[Attachment removed]',$mediaId,null,$m['forwarded_from']?:($u['name']?:('@'.$u['handle'])));
        }
        db()->commit();out(['messages'=>$sent]);
    }
    if ($a==='delete_messages') {
        $ids=array_values(array_unique(array_map('intval',(array)($in['ids']??[]))));if (!$ids||count($ids)>100) out(['error'=>'invalid'],400);
        group_transaction(function() use($id,$ids,$in){
            $messages=[];
            foreach ($ids as $mid) {
                $m=visible_message($id,$mid);
                if (!empty($in['both'])&&(int)$m['receiver_id']<0&&(int)$m['sender_id']!==$id) {
                    [, $access]=group_access($id,-(int)$m['receiver_id']);
                    if (!group_can($access,'delete_messages')) out(['error'=>'forbidden'],403);
                }
                $messages[]=$m;
            }
            if (!empty($in['both'])) erase_messages($messages);
            else {
                foreach ($ids as $mid) q('insert into hidden_messages(user_id,message_id) values(?,?) on conflict do nothing',[$id,$mid]);
                event_for([$id],'delete',['ids'=>$ids]);
            }
        });
        out(['ok'=>true]);
    }
    if ($a==='clear_chat'||$a==='delete_chat') {
        peer_guard($id,$peer);$both=!empty($in['both']);
        if ($peer<0&&$both) out(['error'=>'forbidden'],403);
        $max=max_chat_id($id,$peer);
        db()->beginTransaction();
        if ($both) erase_messages(q('select * from messages where ((sender_id=? and receiver_id=?) or (sender_id=? and receiver_id=?)) and id<=?',[$id,$peer,$peer,$id,$max])->fetchAll(PDO::FETCH_ASSOC));
        $users=$both?array_values(array_unique([$id,$peer])):[$id];
        foreach ($users as $u) {
            $p=$u===$id?$peer:$id;state_ensure($u,$p);
            q('update chat_state set cleared_upto=max(cleared_upto,?),unread=0,deleted=?,deleted_upto=max(deleted_upto,?) where user_id=? and peer_id=?',[$max,(int)($a==='delete_chat'),$max,$u,$p]);
            event_for([$u],'clear',['peer'=>$p,'upto'=>$max,'deleted'=>$a==='delete_chat']);
        }
        db()->commit();out(['ok'=>true]);
    }
    if ($a==='read') {
        peer_guard($id,$peer);$upto=min((int)($in['upto']??0),max_chat_id($id,$peer));
        q('insert into reads(user_id,peer_id,last_id) values(?,?,?) on conflict(user_id,peer_id) do update set last_id=max(last_id,excluded.last_id)',[$id,$peer,max(0,$upto)]);
        state_ensure($id,$peer);q('update chat_state set unread=0 where user_id=? and peer_id=?',[$id,$peer]);out(['ok'=>true]);
    }
    if ($a==='group_attention_read') {
        if ($peer>=0) out(['error'=>'invalid'],400);
        [$group]=group_access($id,-$peer);
        if ($group['kind']!=='group') out(['error'=>'invalid'],400);
        $message=visible_message($id,(int)($in['id']??0));
        if ((int)$message['receiver_id']!==$peer) out(['error'=>'invalid'],400);
        state_ensure($id,$peer);
        q('update chat_state set attention_upto=max(attention_upto,cast(? as integer)) where user_id=? and peer_id=?',[(int)$message['id'],$id,$peer]);
        out(['attention_upto'=>(int)q('select attention_upto from chat_state where user_id=? and peer_id=?',[$id,$peer])->fetchColumn()]);
    }
    if ($a==='pin_message') {
        if (!empty($in['shared'])) {
            group_transaction(function() use($id,$in){
                $message=visible_message($id,(int)($in['id']??0));
                $peer=(int)$message['receiver_id'];
                if ($peer>=0) out(['error'=>'invalid'],400);
                [, $access]=group_access($id,-$peer);
                if (!group_can($access,'pin_messages')) out(['error'=>'forbidden'],403);
                if (!empty($in['remove'])) q('update chat_groups set shared_pin=0 where id=? and shared_pin=?',[-$peer,$message['id']]);
                else q('update chat_groups set shared_pin=? where id=?',[$message['id'],-$peer]);
            });
            out(['ok'=>true]);
        }
        $m=visible_message($id,(int)($in['id']??0));$p=conversation($id,$m);
        if (!empty($in['remove'])) {
            q('delete from message_pins where user_id=? and peer_id=? and message_id=?',[$id,$p,(int)$m['id']]);
        } else {
            q('insert into message_pins(user_id,peer_id,message_id) values(?,?,?) on conflict(user_id,peer_id) do update set message_id=excluded.message_id',[$id,$p,(int)$m['id']]);
        }
        out(['ok'=>true]);
    }
    if ($a==='group_create') {
        $name=trim(mb_substr((string)($in['name']??''),0,80));$kind=(string)($in['kind']??'group');
        if ($name===''||!in_array($kind,['group','channel'],true)) out(['error'=>'invalid'],400);
        $members=array_values(array_unique(array_merge([$id],array_map('intval',(array)($in['members']??[])))));
        if (count($members)>100) out(['error'=>'invalid'],400);
        foreach ($members as $u) {if ($u<1||!q('select 1 from users where id=?',[$u])->fetchColumn()) out(['error'=>'nouser'],404);}
        db()->exec('begin immediate');
        foreach ($members as $u) check_group_invitation($id,$u);
        q('insert into chat_groups(name,kind,owner_id,created) values(?,?,?,?)',[$name,$kind,$id,time()]);$g=(int)db()->lastInsertId();
        foreach ($members as $u) {q('insert into group_members(group_id,user_id) values(?,?)',[$g,$u]);state_ensure($u,-$g);}
        db()->exec('commit');out(['peer'=>-$g]);
    }
    if ($a==='group_update') {
        if ($peer>=0) out(['error'=>'invalid'],400);
        group_transaction(function() use($id,$peer,$in){
            [$group,$access]=group_access($id,-$peer);
            $profile=[];
            if (isset($in['name'])) {
                $name=trim(mb_substr((string)$in['name'],0,80));
                if ($name==='') out(['error'=>'invalid'],400);
                $profile['name']=$name;
            }
            if (array_key_exists('bio',$in)) $profile['bio']=trim(mb_substr((string)$in['bio'],0,160));
            if (array_key_exists('avatar',$in)) $profile['avatar']=validate_profile_avatar((string)$in['avatar']);
            if ($profile&&!group_can($access,'change_info')) out(['error'=>'forbidden'],403);
            $add=array_values(array_unique(array_map('intval',(array)($in['add']??[]))));
            if (count($add)>100) out(['error'=>'invalid'],400);
            if ($add&&!group_can($access,'invite_users')) out(['error'=>'forbidden'],403);
            $remove=(int)($in['remove']??0);
            if ($remove) {
                if (!group_can($access,'restrict_members')||$remove===$id||$remove===(int)$group['owner_id']
                    ||(!$access['owner']&&q('select 1 from group_admins where group_id=? and user_id=?',[-$peer,$remove])->fetchColumn())) {
                    out(['error'=>'forbidden'],403);
                }
            }
            foreach ($add as $u) {
                if ($u<1||!q('select 1 from users where id=?',[$u])->fetchColumn()) out(['error'=>'nouser'],404);
                if (!q('select 1 from group_members where group_id=? and user_id=?',[-$peer,$u])->fetchColumn()) {
                    check_group_invitation($id,$u);
                    group_add_member(-$peer,$u);
                }
            }
            if ($profile) {
                $columns=implode(',',array_map(static fn($field)=>$field.'=?',array_keys($profile)));
                q('update chat_groups set '.$columns.',profile_version=profile_version+1 where id=?',[...array_values($profile),-$peer]);
            }
            if ($remove&&q('select 1 from group_members where group_id=? and user_id=?',[-$peer,$remove])->fetchColumn()) group_remove_member(-$peer,$remove);
        });
        out(['ok'=>true]);
    }
    if ($a==='group_leave') {
        if ($peer>=0) out(['error'=>'invalid'],400);
        group_transaction(function() use($id,$peer){
            [, $access]=group_access($id,-$peer);
            if ($access['owner']) out(['error'=>'owner_leave'],400);
            group_remove_member(-$peer,$id);
        });
        out(['ok'=>true]);
    }

    if ($a==='sessions') {
        $sessions=q('select token,label,created,last_seen from sessions where user_id=? order by last_seen desc',[$id])->fetchAll(PDO::FETCH_ASSOC);
        // Do not expose session credentials to the UI: opaque row identifier only.
        foreach ($sessions as &$session) {$session['current']=hash_equals($session['token'],(string)$in['token']);$session['key']=hash('sha256',$session['token']);unset($session['token']);}unset($session);
        out(['sessions'=>$sessions]);
    }
    if ($a==='revoke_session') {
        foreach (q('select token from sessions where user_id=?',[$id])->fetchAll(PDO::FETCH_COLUMN) as $t) if (hash_equals(hash('sha256',$t),(string)($in['key']??''))&&!hash_equals($t,(string)$in['token'])) q('delete from sessions where token=?',[$t]);
        out(['ok'=>true]);
    }
    if ($a==='logout') {q('delete from sessions where token=? and user_id=?',[(string)$in['token'],$id]);out(['ok'=>true]);}
    if ($a==='group_history') {
        if ($peer>=0) out(['error'=>'invalid'],400);
        peer_guard($id,$peer);
        $after=max(0,(int)($in['after']??0));
        $upto=max(0,(int)($in['upto']??0));
        $rows=q('select m.* from messages m left join chat_state s on s.user_id=? and s.peer_id=m.receiver_id
            where m.receiver_id=? and m.id>? and m.id<=? and m.id>coalesce(s.cleared_upto,0)
            and exists(select 1 from group_members where group_id=? and user_id=?)
            and (m.expires_at=0 or m.expires_at>?)
            and not exists(select 1 from hidden_messages h where h.user_id=? and h.message_id=m.id)
            order by m.id limit 501',[$id,$peer,$after,$upto,-$peer,$id,time(),$id])->fetchAll(PDO::FETCH_ASSOC);
        $more=count($rows)>500;
        if ($more) array_pop($rows);
        out(['m'=>array_map('packed_message',$rows),'more'=>$more]);
    }
    if ($a==='sync') {
        expire_messages();$now=time();
        q('update users set last_seen=? where id=? and last_seen<?',[$now,$id,$now-15]);
        q('update sessions set last_seen=? where token=? and last_seen<?',[$now,(string)$in['token'],$now-30]);
        $sql='select m.* from messages m left join chat_state s on s.user_id=? and s.peer_id=case when m.receiver_id<0 then m.receiver_id when m.sender_id=? then m.receiver_id else m.sender_id end where (m.sender_id=? and m.receiver_id>0 or m.receiver_id=? or m.receiver_id in (select -group_id from group_members where user_id=?)) and m.id>? and m.id>coalesce(s.cleared_upto,0) and not exists(select 1 from hidden_messages h where h.user_id=? and h.message_id=m.id) and (m.expires_at=0 or m.expires_at>?) order by m.id limit 500';
        $rows=q($sql,[$id,$id,$id,$id,$id,max(0,(int)($in['after']??0)),$id,$now])->fetchAll(PDO::FETCH_ASSOC);
        $messages=array_map(static function (array $row) use ($id): array {
            $message=packed_message($row);
            if ((int)$row['sender_id']===$id&&$row['client_key']!==null) $message['client_key']=$row['client_key'];
            return $message;
        },$rows);
        $events=q('select id,kind,data from events where user_id=? and id>? order by id limit 500',[$id,max(0,(int)($in['event_after']??0))])->fetchAll(PDO::FETCH_ASSOC);
        foreach ($events as $i=>$event) $events[$i]=['id'=>(int)$event['id'],'kind'=>$event['kind'],'data'=>json_decode($event['data'],true)];
        $groups=q('select g.*,m.send_text,m.send_media from chat_groups g join group_members m on g.id=m.group_id where m.user_id=?',[$id])->fetchAll(PDO::FETCH_ASSOC);
        $profiles=[];$wanted=[$id];$known=(array)($in['known_avatars']??[]);
        $activeProfile=(int)($in['active_profile']??0);
        if ($activeProfile>0) $wanted[]=$activeProfile;
        foreach ($groups as $g) {
            $members=array_map('intval',q('select user_id from group_members where group_id=?',[$g['id']])->fetchAll(PDO::FETCH_COLUMN));
            $groupId=-(int)$g['id'];$version=(int)$g['profile_version'];
            $admins=group_admin_rows((int)$g['id']);
            $access=group_rights($g,$admins,$id);
            $group=['id'=>$groupId,'name'=>$g['name'],'kind'=>$g['kind'],'owner_id'=>(int)$g['owner_id'],
                'members'=>$members,'handle'=>'','bio'=>$g['bio'],'profile_version'=>$version,'admins'=>array_keys($admins),
                'access'=>$access,'sending'=>group_send_permissions($g,$access),'shared_pin'=>(int)$g['shared_pin']];
            // An empty avatar always clears any cached photo.
            if ($g['avatar']===''||!isset($known[$groupId])||(int)$known[$groupId]!==$version) $group['avatar']=$g['avatar'];
            $profiles[]=$group;$wanted=array_merge($wanted,$members);
        }
        $states=q('select * from chat_state where user_id=?',[$id])->fetchAll(PDO::FETCH_ASSOC);
        foreach ($states as $state) if ((int)$state['peer_id']>0) $wanted[]=(int)$state['peer_id'];
        foreach ($rows as $m) {$wanted[]=(int)$m['sender_id'];if ((int)$m['receiver_id']>0)$wanted[]=(int)$m['receiver_id'];}
        $contacts=array_map('intval',q('select peer_id from contacts where user_id=?',[$id])->fetchAll(PDO::FETCH_COLUMN));
        $blocked=array_map('intval',q('select peer_id from blocks where user_id=?',[$id])->fetchAll(PDO::FETCH_COLUMN));
        $wanted=array_values(array_unique(array_merge($wanted,$contacts,$blocked)));
        foreach (array_chunk($wanted,100) as $chunk) foreach (q('select * from users where id in ('.implode(',',array_fill(0,count($chunk),'?')).')',$chunk)->fetchAll(PDO::FETCH_ASSOC) as $u) {
            $p=profile($u,$id);
            if ($p['avatar']!==''&&isset($known[$p['id']])&&(int)$known[$p['id']]===$p['profile_version']) unset($p['avatar']);
            if (in_array((int)$u['id'],$blocked,true)||q('select 1 from blocks where user_id=? and peer_id=?',[$u['id'],$id])->fetchColumn()) $p['last_seen']=0;
            $profiles[]=$p;
        }
        $receipts=q('select user_id,peer_id,last_id from reads where peer_id=? or peer_id in (select -group_id from group_members where user_id=?)',[$id,$id])->fetchAll(PDO::FETCH_ASSOC);
        $typing=q('select user_id,peer_id from typing where until_ts>? and user_id<>? and (peer_id=? or peer_id in (select -group_id from group_members where user_id=?)) and not exists(select 1 from blocks b where (b.user_id=? and b.peer_id=typing.user_id) or (b.user_id=typing.user_id and b.peer_id=?))',[$now,$id,$id,$id,$id,$id])->fetchAll(PDO::FETCH_ASSOC);
        $timers=q('select peer_a,peer_b,seconds from chat_timers where peer_a=? or peer_b=? or peer_a in (select -group_id from group_members where user_id=?)',[$id,$id,$id])->fetchAll(PDO::FETCH_ASSOC);
        $pins=q('select peer_id,message_id from message_pins where user_id=?',[$id])->fetchAll(PDO::FETCH_ASSOC);
        $settings=user_preferences($id);
        out(['m'=>$messages,'events'=>$events,'users'=>$profiles,'states'=>$states,'contacts'=>$contacts,'blocked'=>$blocked,'reads'=>$receipts,'typing'=>$typing,'timers'=>$timers,'pins'=>$pins,'settings'=>$settings]);
    }
}
