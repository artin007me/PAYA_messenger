<?php
function out($d, int $c = 200): void {
    http_response_code($c);
    echo json_encode($d, JSON_UNESCAPED_UNICODE);
    exit;
}
function mine(array $u): array { return profile($u,(int)$u['id']) + ['phone' => $u['phone']]; }
function norm_phone(string $p): string {
    $p=strtr($p,['۰'=>'0','۱'=>'1','۲'=>'2','۳'=>'3','۴'=>'4','۵'=>'5','۶'=>'6','۷'=>'7','۸'=>'8','۹'=>'9',
        '٠'=>'0','١'=>'1','٢'=>'2','٣'=>'3','٤'=>'4','٥'=>'5','٦'=>'6','٧'=>'7','٨'=>'8','٩'=>'9']);
    $d = preg_replace('/\D/', '', $p);
    if (substr($d, 0, 4) === '0098') $d = '0' . substr($d, 4);
    elseif (substr($d, 0, 2) === '98' && strlen($d) === 12) $d = '0' . substr($d, 2);
    return $d;
}
function check_phone_lookup_limit(int $user): void {
    $now=time();$window=$now-60;
    $blocked=group_transaction(function() use($now,$window,$user){
        q('delete from phone_lookup_limits where window_at<?',[$now-3600]);
        $blocked=false;
        foreach (['user:'.$user=>24,'ip:'.hash('sha256',$_SERVER['REMOTE_ADDR']??'unknown')=>100] as $source=>$limit) {
            q('insert into phone_lookup_limits(source,window_at,attempts) values(?,?,1)
                on conflict(source) do update set attempts=case when window_at<=? then 1 else min(attempts+1,101) end,
                window_at=case when window_at<=? then excluded.window_at else window_at end',[$source,$now,$window,$window]);
            $attempts=(int)q('select attempts from phone_lookup_limits where source=?',[$source])->fetchColumn();
            $blocked=$blocked||$attempts>$limit;
        }
        return $blocked;
    });
    if ($blocked) out(['error'=>'lookup_limit'],429);
}
function clean_handle(string $h): string { return strtolower(ltrim(trim($h), '@')); }
function current_user(array $in): array {
    $t = (string)($in['token'] ?? '');
    if (strlen($t) < 20) out(['error' => 'auth'], 401);
    $u = q('select u.* from users u join sessions s on s.user_id=u.id where s.token=?', [$t])->fetch(PDO::FETCH_ASSOC);
    if (!$u) out(['error' => 'auth'], 401);
    return $u;
}
function run_action(string $a, array $in): void {
    $str = fn($k) => (string)($in[$k] ?? '');

    if ($a === 'register') {
        $ph = norm_phone($str('phone')); $pw = $str('password');
        if (!preg_match('/^\d{10,15}$/', $ph) || strlen($pw) < 6) out(['error' => 'invalid'], 400);
        if (q('select 1 from users where phone=?', [$ph])->fetch()) out(['error' => 'taken'], 409);
        $t = bin2hex(random_bytes(24));
        q('insert into users(phone,hash,token,created) values(?,?,?,?)', [$ph, password_hash($pw, PASSWORD_DEFAULT), $t, time()]);
        q('insert into sessions(token,user_id,label,created,last_seen) values(?,?,?,?,?)', [$t, (int)db()->lastInsertId(), session_label(), time(), time()]);
        out(['token' => $t]);
    }
    if ($a === 'login') {
        $r = q('select id,hash from users where phone=?', [norm_phone($str('phone'))])->fetch(PDO::FETCH_ASSOC);
        if (!$r || !password_verify($str('password'), $r['hash'])) out(['error' => 'bad'], 401);
        $t = bin2hex(random_bytes(24));
        q('insert into sessions(token,user_id,label,created,last_seen) values(?,?,?,?,?)', [$t,(int)$r['id'],session_label(),time(),time()]);
        out(['token' => $t]);
    }

    $me = current_user($in);
    $id = (int)$me['id'];
    run_web_push_action($a,$in);
    run_android_action($a,$in,$me);

    if ($a === 'me') out(['me' => mine($me)]);

    if ($a === 'update_profile') {
        $name = trim(mb_substr($str('name'), 0, 40));
        $handle = clean_handle($str('handle'));
        $bio = trim(mb_substr($str('bio'), 0, 70));
        if ($name === '') out(['error' => 'name_required'], 400);
        if ($handle !== '') {
            if (!preg_match('/^[a-z][a-z0-9_]{4,31}$/', $handle)) out(['error' => 'handle_invalid'], 400);
            if (q('select 1 from users where handle=? and id<>?', [$handle, $id])->fetch()) out(['error' => 'handle_taken'], 409);
        }
        $sql = 'update users set name=?, handle=?, bio=?, profile_version=profile_version+1'; $p = [$name, $handle === '' ? null : $handle, $bio];
        if (array_key_exists('avatar', $in)) {
            $sql .= ', avatar=?'; $p[] = validate_profile_avatar($str('avatar'));
        }
        $p[] = $id;
        q($sql . ' where id=?', $p);
        out(['me' => mine(q('select * from users where id=?', [$id])->fetch(PDO::FETCH_ASSOC))]);
    }

    if ($a === 'find') {
        $u = q('select * from users where handle=?', [clean_handle($str('handle'))])->fetch(PDO::FETCH_ASSOC);
        out($u ? ['ok' => true, 'user' => profile($u,$id)] : ['ok' => false]);
    }

    if ($a === 'profiles') {
        $ids = array_slice(array_map('intval', (array)($in['ids'] ?? [])), 0, 100);
        if (!$ids) out(['users' => []]);
        $rows = q('select * from users where id in (' . implode(',', array_fill(0, count($ids), '?')) . ')', $ids)->fetchAll(PDO::FETCH_ASSOC);
        out(['users' => array_map(static fn(array $u)=>profile($u,$id),$rows)]);
    }

    run_media_action($a,$in,$me);
    run_chat_action($a,$in,$me);
    out(['error' => 'unknown'], 404);
}
function session_label(): string {
    $ua=(string)($_SERVER['HTTP_USER_AGENT']??'Browser');
    $os=strpos($ua,'Android')!==false?'Android':(strpos($ua,'iPhone')!==false?'iPhone':(strpos($ua,'Windows')!==false?'Windows':(strpos($ua,'Mac')!==false?'Mac':'Linux')));
    $browser=strpos($ua,'Firefox')!==false?'Firefox':(strpos($ua,'Edg/')!==false?'Edge':(strpos($ua,'Chrome')!==false?'Chrome':'Browser'));
    return $browser.' on '.$os;
}
