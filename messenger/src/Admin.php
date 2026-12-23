<?php
function admin_credentials(): array {
    $file=MSG_ROOT.'/config/admin.local.php';
    $local=is_file($file)?require $file:[];
    return [
        'username'=>trim((string)(getenv('PAYA_ADMIN_USERNAME')?:($local['username']??''))),
        'hash'=>(string)(getenv('PAYA_ADMIN_PASSWORD_HASH')?:($local['password_hash']??'')),
    ];
}

function admin_start_session(bool $secure): void {
    session_name('paya_admin');
    $directory=rtrim(dirname($_SERVER['SCRIPT_NAME']??'/admin/index.php'),'/');
    if (!session_start([
        'use_strict_mode'=>1,
        'use_only_cookies'=>1,
        'cookie_path'=>($directory?:'/'),
        'cookie_secure'=>$secure,
        'cookie_httponly'=>true,
        'cookie_samesite'=>'Strict',
    ])) throw new RuntimeException('Cannot start admin session');
    $_SESSION['csrf']??=bin2hex(random_bytes(32));
}

function admin_stamp(array $credentials): string {
    return hash('sha256',$credentials['username']."\0".$credentials['hash']);
}

function admin_signed_in(array $credentials): bool {
    if (!isset($_SESSION['admin_stamp'],$_SESSION['started_at'],$_SESSION['seen_at'])) return false;
    $now=time();
    if (!hash_equals(admin_stamp($credentials),$_SESSION['admin_stamp'])
        || $now-$_SESSION['started_at']>28800 || $now-$_SESSION['seen_at']>1800) {
        unset($_SESSION['admin_stamp'],$_SESSION['started_at'],$_SESSION['seen_at']);
        return false;
    }
    $_SESSION['seen_at']=$now;
    return true;
}

function admin_login(array $credentials,string $username,string $password): string {
    $source=hash('sha256',$_SERVER['REMOTE_ADDR']??'unknown');
    $now=time();
    $cutoff=$now-900;
    q('insert into admin_login_limits(source,window_at,attempts) values(?,?,1)
        on conflict(source) do update set
        attempts=case when window_at<=? then 1 else min(attempts+1,9) end,
        window_at=case when window_at<=? then excluded.window_at else window_at end',
        [$source,$now,$cutoff,$cutoff]);
    $attempts=(int)q('select attempts from admin_login_limits where source=?',[$source])->fetchColumn();
    if ($attempts>8) return 'تعداد تلاش‌های ورود زیاد است. ۱۵ دقیقه بعد دوباره امتحان کنید.';
    $validPassword=password_verify($password,$credentials['hash']);
    if (!$validPassword || !hash_equals($credentials['username'],$username)) return 'نام کاربری یا رمز عبور درست نیست.';
    q('delete from admin_login_limits where source=?',[$source]);
    if (!session_regenerate_id(true)) throw new RuntimeException('Cannot regenerate admin session');
    $_SESSION=[
        'admin_stamp'=>admin_stamp($credentials),
        'started_at'=>$now,
        'seen_at'=>$now,
        'csrf'=>bin2hex(random_bytes(32)),
    ];
    return '';
}

function admin_remove_media(int $id,string $actor): array {
    $db=db();
    $db->exec('begin immediate');
    try {
        $media=q('select * from media where id=?',[$id])->fetch(PDO::FETCH_ASSOC);
        if ($media && !(int)$media['deleted_at']) {
            $media['deleted_at']=time();
            q('update media set deleted_at=? where id=?',[$media['deleted_at'],$id]);
            q('insert into admin_audit(action,media_id,actor,created_at) values(?,?,?,?)',
                ['delete_media',$id,$actor,$media['deleted_at']]);
            $affected=[];
            foreach (q('select id,sender_id,receiver_id from messages where media_id=?',[$id])->fetchAll(PDO::FETCH_ASSOC) as $message) {
                foreach (peers_for((int)$message['sender_id'],(int)$message['receiver_id']) as $user) {
                    $affected[$user][]=(int)$message['id'];
                }
            }
            foreach ($affected as $user=>$ids) {
                foreach (array_chunk($ids,200) as $chunk) event_for([(int)$user],'media_removed',['media_id'=>$id,'ids'=>$chunk]);
            }
        }
        $db->exec('commit');
    } catch (Throwable $e) {
        $db->exec('rollback');
        throw $e;
    }
    if (!$media) return ['found'=>false,'purged'=>false];
    return ['found'=>true,'purged'=>purge_deleted_media($media)];
}

const ADMIN_MEDIA_PAGE_SIZE=25;

function admin_media_ids($input): array {
    if (!is_array($input)||count($input)>ADMIN_MEDIA_PAGE_SIZE) return [];
    $ids=[];
    foreach ($input as $value) {
        $id=is_string($value)?filter_var($value,FILTER_VALIDATE_INT,['options'=>['min_range'=>1]]):false;
        if ($id===false) return [];
        $ids[$id]=$id;
    }
    return array_values($ids);
}

function admin_selected_media(array $ids): array {
    if (!$ids) return [];
    $parameters=implode(',',array_fill(0,count($ids),'?'));
    return q("select id,name,size from media where id in ($parameters) and deleted_at=0 order by id desc",$ids)->fetchAll(PDO::FETCH_ASSOC);
}

function admin_remove_selected_media(array $ids,string $actor): array {
    $purged=$pending=$failed=0;
    foreach ($ids as $id) {
        try {
            $result=admin_remove_media($id,$actor);
            if (!$result['found']) $failed++;
            elseif ($result['purged']) $purged++;
            else $pending++;
        } catch (Throwable $error) {
            log_error($error);
            $failed++;
        }
    }
    return compact('purged','pending','failed');
}

function admin_avatar_source(bool $includeAvatar=false): string {
    $userAvatar=$includeAvatar?',u.avatar':'';
    $groupAvatar=$includeAvatar?',g.avatar':'';
    return "(
        select 'user' as subject,u.id,u.name,u.handle,u.id as owner_id,u.name as owner_name,u.handle as owner_handle,
            u.profile_version,length(cast(u.avatar as blob)) as bytes $userAvatar
        from users u where u.avatar<>''
        union all
        select g.kind,g.id,g.name,null,g.owner_id,u.name,u.handle,g.profile_version,length(cast(g.avatar as blob)) $groupAvatar
        from chat_groups g left join users u on u.id=g.owner_id where g.avatar<>''
    )";
}

function admin_avatar_list(string $search,string $filter,string $sort,int $page): array {
    $source=admin_avatar_source();
    $parameters=[];$clauses=[];
    if (in_array($filter,['user','group','channel'],true)) {
        $clauses[]='subject=?';$parameters[]=$filter;
    }
    if ($search!=='') {
        $like='%'.strtr($search,['!'=>'!!','%'=>'!%','_'=>'!_']).'%';
        $clauses[]="(name like ? escape '!' or handle like ? escape '!' or owner_name like ? escape '!' or owner_handle like ? escape '!')";
        array_push($parameters,$like,$like,$like,$like);
    }
    $where=$clauses?' where '.implode(' and ',$clauses):'';
    $total=(int)q("select count(*) from $source$where",$parameters)->fetchColumn();
    $size=ADMIN_MEDIA_PAGE_SIZE;
    $lastPage=max(1,(int)ceil($total/$size));
    $page=min($page,$lastPage);$offset=($page-1)*$size;
    $order=$sort==='name'?'name collate nocase,subject,id':'bytes desc,subject,id';
    $rows=q("select * from $source$where order by $order limit $size offset $offset",$parameters)->fetchAll(PDO::FETCH_ASSOC);
    return compact('total','rows','page','lastPage');
}

function admin_avatar_detail(string $subject,int $id,bool $includeAvatar=false): ?array {
    if ($id<1||!in_array($subject,['user','group','channel'],true)) return null;
    $source=admin_avatar_source($includeAvatar);
    return q("select * from $source where subject=? and id=?",[$subject,$id])->fetch(PDO::FETCH_ASSOC)?:null;
}

function admin_remove_avatar(string $subject,int $id,int $version,string $actor): string {
    $db=db();
    $db->exec('begin immediate');
    try {
        $record=admin_avatar_detail($subject,$id);
        if (!$record) {
            $result='missing';
        } elseif ((int)$record['profile_version']!==$version) {
            $result='stale';
        } else {
            $table=$subject==='user'?'users':'chat_groups';
            q("update $table set avatar='',profile_version=profile_version+1 where id=?",[$id]);
            q('insert into admin_avatar_audit(subject,subject_id,subject_name,bytes,actor,created_at) values(?,?,?,?,?,?)',
                [$subject,$id,$record['name']?:($record['handle']?:''),(int)$record['bytes'],$actor,time()]);
            $result='deleted';
        }
        $db->exec('commit');
        return $result;
    } catch (Throwable $e) {
        $db->exec('rollback');
        throw $e;
    }
}

function admin_storage_usage(): array {
    $usage=[];
    $folder=MSG_ROOT.'/storage/media/';
    foreach (q('select kind,path from media where purged_at=0') as $file) {
        if (!preg_match('/\A[0-9a-f]{48}\z/',$file['path'])) continue;
        $path=$folder.$file['path'];
        if (!is_file($path)||is_link($path)) continue;
        $size=@filesize($path);
        if ($size===false) continue;
        $kind=$file['kind'];
        $usage[$kind]??=['kind'=>$kind,'files'=>0,'bytes'=>0];
        $usage[$kind]['files']++;
        $usage[$kind]['bytes']+=$size;
    }
    $avatars=q('select count(*) as files, coalesce(sum(bytes),0) as bytes from '.admin_avatar_source())->fetch(PDO::FETCH_ASSOC);
    if ((int)$avatars['files']) $usage['avatar']=['kind'=>'avatar']+$avatars;
    usort($usage,static fn(array $a,array $b): int=>$b['bytes']<=>$a['bytes']);
    return ['files'=>array_sum(array_column($usage,'files')),'bytes'=>array_sum(array_column($usage,'bytes')),'kinds'=>$usage];
}

function admin_overview(int $days): array {
    $stats=q("select
        (select count(*) from users) as users,
        (select count(*) from users where last_seen>=?) as active,
        (select count(*) from messages where expires_at=0 or expires_at>?) as messages,
        (select count(*) from chat_groups where kind='group') as groups,
        (select count(*) from chat_groups where kind='channel') as channels,
        (select count(*) from media where deleted_at=0) as files,
        (select count(*) from media where deleted_at>0 and purged_at=0) as pending",
        [time()-86400,time()])->fetch(PDO::FETCH_ASSOC);
    $storage=admin_storage_usage();
    $recentUsers=q('select id,name,handle,created from users order by id desc limit 5')->fetchAll(PDO::FETCH_ASSOC);
    $largest=q('select m.id,m.name,m.kind,m.size,u.name as owner_name,u.handle as owner_handle
        from media m left join users u on u.id=m.owner_id where m.deleted_at=0 order by m.size desc,m.id desc limit 5')->fetchAll(PDO::FETCH_ASSOC);
    $audit=q("select a.media_id,a.actor,a.created_at,m.name,m.purged_at,'media' as target
        from admin_audit a join media m on m.id=a.media_id
        union all
        select null,actor,created_at,subject_name,1,'avatar' from admin_avatar_audit
        order by created_at desc limit 5")->fetchAll(PDO::FETCH_ASSOC);
    $activity=admin_daily_messages($days);
    return compact('stats','storage','recentUsers','largest','audit','activity','days');
}

function admin_daily_messages(int $days): array {
    $today=new DateTimeImmutable('today',new DateTimeZone('Asia/Tehran'));
    $first=$today->modify('-'.($days-1).' days');
    $end=$today->modify('+1 day');
    $rows=q("select date(ts+cast(? as integer),'unixepoch') as day,count(*) as total
        from messages where ts>=? and ts<? group by day",
        [$today->getOffset(),$first->getTimestamp(),$end->getTimestamp()])->fetchAll(PDO::FETCH_KEY_PAIR);
    $activity=[];
    for ($date=$first;$date<$end;$date=$date->modify('+1 day')) {
        $activity[]=['date'=>$date,'total'=>(int)($rows[$date->format('Y-m-d')]??0)];
    }
    return $activity;
}

function admin_list(string $view,string $search,string $filter,string $sort,int $page): array {
    $size=ADMIN_MEDIA_PAGE_SIZE;
    $parameters=[];
    $clauses=[];
    $like='%'.strtr($search,['!'=>'!!','%'=>'!%','_'=>'!_']).'%';
    if ($view==='users') {
        $from='users u';
        $select='u.id,u.name,u.handle,u.phone,u.created,u.last_seen,
            (select count(*) from messages where sender_id=u.id) as messages,
            (select count(*) from media where owner_id=u.id and deleted_at=0) as uploads';
        $order='u.id desc';
        if ($search!=='') {
            $clauses[]="(u.name like ? escape '!' or u.handle like ? escape '!' or u.phone like ? escape '!')";
            $parameters=[$like,$like,$like];
        }
    } else {
        $from='media m left join users u on u.id=m.owner_id';
        $select='m.id,m.name,m.size,m.kind,m.created,m.owner_id,m.deleted_at,m.purged_at,u.name as owner_name,u.handle as owner_handle';
        $order=$sort==='size'?'m.size desc,m.id desc':'m.id desc';
        if (in_array($filter,['image','voice','audio','video','file'],true)) {
            $clauses[]='m.kind=? and m.deleted_at=0';
            $parameters[]=$filter;
        } elseif ($filter==='unused') {
            $clauses[]='m.deleted_at=0 and not exists(select 1 from messages where media_id=m.id)';
        } elseif ($filter==='deleted') {
            $clauses[]='m.deleted_at>0';
        } elseif ($filter==='pending') {
            $clauses[]='m.deleted_at>0 and m.purged_at=0';
        } else {
            $clauses[]='m.deleted_at=0';
        }
        if ($search!=='') {
            $clauses[]="(m.name like ? escape '!' or u.name like ? escape '!' or u.handle like ? escape '!')";
            array_push($parameters,$like,$like,$like);
        }
    }
    $where=$clauses?' where '.implode(' and ',$clauses):'';
    $total=(int)q("select count(*) from $from$where",$parameters)->fetchColumn();
    $lastPage=max(1,(int)ceil($total/$size));
    $page=min($page,$lastPage);
    $offset=($page-1)*$size;
    $rows=q("select $select from $from$where order by $order limit $size offset $offset",$parameters)->fetchAll(PDO::FETCH_ASSOC);
    return compact('total','rows','page','lastPage');
}

function admin_report_page(string $from,string $select,string $where,array $args,string $order,int $page,int $size=ADMIN_MEDIA_PAGE_SIZE): array {
    $total=(int)q("select count(*) from $from$where",$args)->fetchColumn();
    $lastPage=max(1,(int)ceil($total/$size));
    $page=min($page,$lastPage);
    $offset=($page-1)*$size;
    $rows=q("select $select from $from$where order by $order limit $size offset $offset",$args)->fetchAll(PDO::FETCH_ASSOC);
    return compact('total','rows','page','lastPage');
}

function admin_message_list(int $page,?int $sender=null,bool $recent=false): array {
    $from='messages m left join users s on s.id=m.sender_id
        left join users r on r.id=m.receiver_id
        left join chat_groups g on m.receiver_id<0 and g.id=-m.receiver_id
        left join media f on f.id=m.media_id';
    $select='m.id,m.text,m.ts,m.edited_at,m.sender_id,m.receiver_id,m.media_id,
        s.name as sender_name,s.handle as sender_handle,r.name as receiver_name,r.handle as receiver_handle,
        g.kind as group_kind,g.name as group_name,f.name as file_name,f.kind as file_kind,f.deleted_at';
    $where=' where (m.expires_at=0 or m.expires_at>?)';
    $args=[time()];
    if ($sender!==null) {$where.=' and m.sender_id=?';$args[]=$sender;}
    return admin_report_page($from,$select,$where,$args,'m.id desc',$recent?1:$page,$recent?12:ADMIN_MEDIA_PAGE_SIZE);
}

function admin_room_list(string $kind,int $page): array {
    $from='chat_groups g left join users u on u.id=g.owner_id';
    $select='g.name,g.kind,g.created,g.owner_id,u.name as owner_name,u.handle as owner_handle,
        (select count(*) from group_members m where m.group_id=g.id) as members';
    $kind=$kind==='channel'?'channel':'group';
    return admin_report_page($from,$select,' where g.kind=?',[$kind],'g.id desc',$page);
}

function admin_user_detail(int $id): ?array {
    $user=q('select id,name,handle,phone,bio,created,last_seen from users where id=?',[$id])->fetch(PDO::FETCH_ASSOC);
    if (!$user) return null;
    $stats=q('select
        (select count(*) from messages where sender_id=? and (expires_at=0 or expires_at>?)) as sent,
        (select count(*) from media where owner_id=? and deleted_at=0) as uploads,
        (select coalesce(sum(size),0) from media where owner_id=? and deleted_at=0) as bytes,
        (select count(*) from group_members where user_id=?) as groups,
        (select count(*) from contacts where user_id=?) as contacts,
        (select count(*) from sessions where user_id=?) as sessions',
        [$id,time(),$id,$id,$id,$id,$id])->fetch(PDO::FETCH_ASSOC);
    return compact('user','stats');
}

function admin_user_section(array $user,string $section,int $page): array {
    $id=(int)$user['id'];
    return match($section) {
        'sent','recent'=>admin_message_list($page,$id,$section==='recent'),
        'uploads'=>admin_report_page('media','id,name,kind,size,created',' where owner_id=? and deleted_at=0',[$id],'id desc',$page),
        'memberships'=>admin_report_page('contacts c join users u on u.id=c.peer_id','u.id,u.name,u.handle',' where c.user_id=?',[$id],'u.name collate nocase,u.id',$page),
        'sessions'=>admin_report_page('sessions','label,created,last_seen',' where user_id=?',[$id],'last_seen desc,created desc,token',$page),
        'rooms'=>admin_report_page('chat_groups g join group_members m on m.group_id=g.id
            left join group_admins a on a.group_id=g.id and a.user_id=m.user_id',
            'g.name,g.kind,g.owner_id,a.user_id as admin_id',' where m.user_id=?',[$id],'g.id desc',$page),
        'profile'=>[],
    };
}

function admin_media_detail(int $id): ?array {
    $media=q('select m.id,m.owner_id,m.mime,m.name,m.size,m.kind,m.created,m.deleted_at,m.purged_at,
        u.name as owner_name,u.handle as owner_handle,
        (select count(*) from messages where media_id=m.id) as message_count
        from media m left join users u on u.id=m.owner_id where m.id=?',[$id])->fetch(PDO::FETCH_ASSOC);
    if (!$media) return null;
    $audit=q('select actor,created_at from admin_audit where media_id=? order by id desc limit 1',[$id])->fetch(PDO::FETCH_ASSOC)?:null;
    $uses=q('select m.id,m.ts,m.sender_id,m.receiver_id,u.name as sender_name,u.handle as sender_handle,g.kind as group_kind
        from messages m left join users u on u.id=m.sender_id
        left join chat_groups g on m.receiver_id<0 and g.id=-m.receiver_id where m.media_id=? order by m.id desc limit 12',
        [$id])->fetchAll(PDO::FETCH_ASSOC);
    return compact('media','audit','uses');
}
