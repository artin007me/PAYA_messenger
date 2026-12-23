<?php

const GROUP_ADMIN_RIGHTS=['change_info','delete_messages','restrict_members','invite_users','pin_messages','add_admins','post_messages'];
const GROUP_DEFAULT_PERMISSIONS=['send_text'=>true,'send_media'=>true,'invite_users'=>false,'pin_messages'=>false,'change_info'=>false];

function group_rights(array $group,array $admins,int $user): array {
    $own=(int)$group['owner_id']===$user;
    $defaults=array_replace(GROUP_DEFAULT_PERMISSIONS,json_decode($group['permissions'],true)?:[]);
    $role=$admins[$user]??null;
    $grants=$role?json_decode($role['rights'],true):[];
    $available=$group['kind']==='channel'?GROUP_ADMIN_RIGHTS:array_diff(GROUP_ADMIN_RIGHTS,['post_messages']);
    return ['owner'=>$own,'admin'=>$role!==null,'grants'=>$own?array_values($available):$grants,'defaults'=>$defaults];
}

function group_admin_rows(int $group): array {
    $rows=[];
    foreach (q('select user_id,rights,granted_by from group_admins where group_id=?',[$group])->fetchAll(PDO::FETCH_ASSOC) as $row) {
        $rows[(int)$row['user_id']]=$row;
    }
    return $rows;
}

function group_access(int $user,int $group): array {
    $row=q('select g.*,m.send_text,m.send_media from chat_groups g join group_members m on m.group_id=g.id
        where g.id=? and m.user_id=?',[$group,$user])->fetch(PDO::FETCH_ASSOC);
    if (!$row) out(['error'=>'forbidden'],403);
    $role=q('select rights,granted_by from group_admins where group_id=? and user_id=?',[$group,$user])->fetch(PDO::FETCH_ASSOC);
    return [$row,group_rights($row,$role?[$user=>$role]:[],$user)];
}

function group_can(array $access,string $right): bool {
    return $access['owner']||in_array($right,$access['grants'],true)
        ||(in_array($right,['change_info','invite_users','pin_messages'],true)&&$access['defaults'][$right]);
}

function group_send_permissions(array $group,array $access,?array $member=null): array {
    if ($group['kind']==='channel') {
        $can=group_can($access,'post_messages');
        return ['text'=>$can,'media'=>$can];
    }
    if ($access['owner']||$access['admin']) return ['text'=>true,'media'=>true];
    $member=$member??$group;
    return [
        'text'=>(bool)($member['send_text']??$access['defaults']['send_text']),
        'media'=>(bool)($member['send_media']??$access['defaults']['send_media']),
    ];
}

function group_transaction(callable $run) {
    $db=db();
    $db->exec('begin immediate');
    try {
        $result=$run();
        $db->exec('commit');
        return $result;
    } catch (Throwable $e) {
        $db->exec('rollback');
        throw $e;
    }
}

function group_management_view(array $group,array $access,int $user): array {
    $id=(int)$group['id'];
    $roles=group_admin_rows($id);
    $members=q('select user_id,send_text,send_media from group_members where group_id=? order by user_id',[$id])->fetchAll(PDO::FETCH_ASSOC);
    $banned=group_can($access,'restrict_members')
        ?q('select user_id from group_bans where group_id=? order by user_id',[$id])->fetchAll(PDO::FETCH_COLUMN):[];
    $people=array_merge(array_column($members,'user_id'),$banned);
    $profiles=[];
    if ($people) {
        $params=implode(',',array_fill(0,count($people),'?'));
        foreach (q("select * from users where id in ($params)",$people)->fetchAll(PDO::FETCH_ASSOC) as $person) {
            $profiles[]=profile($person,$user);
        }
    }
    foreach ($members as &$member) {
        $member['user_id']=(int)$member['user_id'];
        $member['role']=$member['user_id']===(int)$group['owner_id']?'owner':(isset($roles[$member['user_id']])?'admin':'member');
        $record=$roles[$member['user_id']]??null;
        $member['rights']=$record?json_decode($record['rights'],true):[];
        $member['editable']=$member['role']!=='owner'&&$member['user_id']!==$user
            &&($access['owner']||(group_can($access,'add_admins')&&(!$record||
                ((int)$record['granted_by']===$user&&!array_diff($member['rights'],$access['grants'])))));
    }
    return ['members'=>$members,'banned'=>array_map('intval',$banned),'profiles'=>$profiles];
}

function group_set_admin(array $group,array $access,int $user,array $in): void {
    if (!group_can($access,'add_admins')) out(['error'=>'forbidden'],403);
    $target=(int)($in['user']??0);$id=(int)$group['id'];
    if ($target<1||$target===$user||$target===(int)$group['owner_id']
        ||!q('select 1 from group_members where group_id=? and user_id=?',[$id,$target])->fetchColumn()) out(['error'=>'forbidden'],403);
    $existing=q('select granted_by,rights from group_admins where group_id=? and user_id=?',[$id,$target])->fetch(PDO::FETCH_ASSOC);
    if (!$access['owner']&&$existing&&((int)$existing['granted_by']!==$user||array_diff(json_decode($existing['rights'],true),$access['grants']))) {
        out(['error'=>'forbidden'],403);
    }
    $rights=$in['rights']??null;
    if (!is_array($rights)||!array_is_list($rights)) out(['error'=>'invalid'],400);
    foreach ($rights as $right) if (!is_string($right)||!in_array($right,$access['grants'],true)) out(['error'=>'forbidden'],403);
    if (!empty($in['remove'])) {
        q('delete from group_admins where group_id=? and user_id=?',[$id,$target]);
    } else {
        q('insert into group_admins(group_id,user_id,rights,granted_by) values(?,?,?,?)
            on conflict(group_id,user_id) do update set rights=excluded.rights',[$id,$target,json_encode(array_values(array_unique($rights))),$user]);
        q('update group_members set send_text=null,send_media=null where group_id=? and user_id=?',[$id,$target]);
    }
}

function group_moderate(array $group,array $access,int $user,array $in): void {
    if (!group_can($access,'restrict_members')) out(['error'=>'forbidden'],403);
    $target=(int)($in['user']??0);$id=(int)$group['id'];$peer=-$id;
    $action=$in['mode']??'';
    if ($target<1||$target===$user||$target===(int)$group['owner_id']) out(['error'=>'forbidden'],403);
    if ($action==='unban') {
        q('delete from group_bans where group_id=? and user_id=?',[$id,$target]);
        return;
    }
    if (!q('select 1 from group_members where group_id=? and user_id=?',[$id,$target])->fetchColumn()
        ||q('select 1 from group_admins where group_id=? and user_id=?',[$id,$target])->fetchColumn()) out(['error'=>'forbidden'],403);
    if ($action==='ban') {
        q('insert into group_bans(group_id,user_id) values(?,?) on conflict do nothing',[$id,$target]);
        group_remove_member($id,$target);
        return;
    }
    if ($action!=='restrict'||$group['kind']!=='group') out(['error'=>'invalid'],400);
    $text=$in['send_text']??null;$media=$in['send_media']??null;
    if (($text!==null&&!is_bool($text))||($media!==null&&!is_bool($media))) out(['error'=>'invalid'],400);
    q('update group_members set send_text=?,send_media=? where group_id=? and user_id=?',[
        $text===null?null:(int)$text,$media===null?null:(int)$media,$id,$target,
    ]);
}

function group_remove_member(int $group,int $user): void {
    q('delete from group_admins where group_id=? and user_id=?',[$group,$user]);
    q('delete from group_members where group_id=? and user_id=?',[$group,$user]);
    q('delete from typing where user_id=? and peer_id=?',[$user,-$group]);
    event_for([$user],'leave',['peer'=>-$group]);
}

function group_add_member(int $group,int $user): void {
    if (q('select 1 from group_bans where group_id=? and user_id=?',[$group,$user])->fetchColumn()) out(['error'=>'group_banned'],403);
    $joined=q('insert into group_members(group_id,user_id) values(?,?) on conflict do nothing',[$group,$user])->rowCount();
    state_ensure($user,-$group);
    $history=$joined?max_chat_id($user,-$group):0;
    q('update chat_state set deleted=0,attention_upto=max(attention_upto,cast(? as integer)) where user_id=? and peer_id=?',[$history,$user,-$group]);
}

function group_create_invite(int $group,int $user,bool $primary,int $duration,int $limit): void {
    $now=time();
    q('insert into group_invites(token,group_id,creator_id,is_primary,expires_at,usage_limit,created_at) values(?,?,?,?,?,?,?)',
        [bin2hex(random_bytes(24)),$group,$user,(int)$primary,$duration?$now+$duration:0,$limit,$now]);
}

function group_invites(int $group,int $user,array $in): array {
    $mode=$in['mode']??'list';
    if ($mode==='create') {
        $duration=(int)($in['duration']??0);$limit=(int)($in['limit']??0);
        if (!in_array($duration,[0,3600,86400,604800],true)||$limit<0||$limit>1000) out(['error'=>'invalid'],400);
        group_create_invite($group,$user,false,$duration,$limit);
    } elseif ($mode==='revoke') {
        $token=$in['invite']??null;
        if (!is_string($token)||!preg_match('/\A[0-9a-f]{48}\z/',$token)) out(['error'=>'invalid'],400);
        q('update group_invites set revoked_at=? where token=? and group_id=? and revoked_at=0',[time(),$token,$group]);
    } elseif ($mode!=='list') {
        out(['error'=>'invalid'],400);
    }
    if (!q('select 1 from group_invites where group_id=? and is_primary=1 and revoked_at=0',[$group])->fetchColumn()) {
        group_create_invite($group,$user,true,0,0);
    }
    return ['invites'=>q('select token,is_primary,expires_at,usage_limit,uses from group_invites
        where group_id=? and revoked_at=0 order by is_primary desc, created_at desc, rowid desc',[$group])->fetchAll(PDO::FETCH_ASSOC)];
}

function group_invite_target(int $user,array $in,bool $join): array {
    $token=$in['invite']??null;
    if (!is_string($token)||!preg_match('/\A[0-9a-f]{48}\z/',$token)) out(['error'=>'invite_unavailable'],404);
    $row=q('select i.*,g.name,g.kind from group_invites i join chat_groups g on g.id=i.group_id where token=?',[$token])->fetch(PDO::FETCH_ASSOC);
    if (!$row||(int)$row['revoked_at']||((int)$row['expires_at']&&(int)$row['expires_at']<=time())) out(['error'=>'invite_unavailable'],404);
    $id=(int)$row['group_id'];
    if (q('select 1 from group_bans where group_id=? and user_id=?',[$id,$user])->fetchColumn()) out(['error'=>'group_banned'],403);
    $member=(bool)q('select 1 from group_members where group_id=? and user_id=?',[$id,$user])->fetchColumn();
    if (!$member&&(int)$row['usage_limit']&&(int)$row['uses']>=(int)$row['usage_limit']) out(['error'=>'invite_unavailable'],404);
    if ($join) {
        group_add_member($id,$user);
        if (!$member) q('update group_invites set uses=uses+1 where token=?',[$token]);
    }
    $count=(int)q('select count(*) from group_members where group_id=?',[$id])->fetchColumn();
    return ['peer'=>-$id,'name'=>$row['name'],'kind'=>$row['kind'],'count'=>$count,'member'=>$join||$member];
}

function run_group_management(string $action,int $user,array $in): void {
    if ($action==='group_invite_preview') out(group_invite_target($user,$in,false));
    if ($action==='group_invite_join') out(group_transaction(fn()=>group_invite_target($user,$in,true)));
    if (!in_array($action,['group_manage','group_admin','group_permissions','group_moderate','group_invites'],true)) return;
    $peer=(int)($in['peer']??0);
    if ($peer>=0) out(['error'=>'invalid'],400);
    if ($action==='group_manage') {
        [$group,$access]=group_access($user,-$peer);
        if (!$access['owner']&&!$access['admin']) out(['error'=>'forbidden'],403);
        out(group_management_view($group,$access,$user));
    }
    out(group_transaction(function() use($action,$user,$peer,$in){
        [$group,$access]=group_access($user,-$peer);
        if ($action==='group_admin') group_set_admin($group,$access,$user,$in);
        elseif ($action==='group_moderate') group_moderate($group,$access,$user,$in);
        elseif ($action==='group_permissions') {
            if ($group['kind']!=='group'||!group_can($access,'restrict_members')) out(['error'=>'forbidden'],403);
            $permissions=$in['permissions']??null;
            if (!is_array($permissions)) out(['error'=>'invalid'],400);
            foreach ($permissions as $key=>$value) {
                if (!array_key_exists($key,GROUP_DEFAULT_PERMISSIONS)||!is_bool($value)) out(['error'=>'invalid'],400);
            }
            q('update chat_groups set permissions=? where id=?',[json_encode(array_replace($access['defaults'],$permissions)),-$peer]);
        } else {
            if (!in_array('invite_users',$access['grants'],true)) out(['error'=>'forbidden'],403);
            return group_invites(-$peer,$user,$in);
        }
        return ['ok'=>true];
    }));
}
