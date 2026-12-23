<?php

function run_android_action(string $action,array $in,array $me): void {
    if ($action==='match_phone_contacts') {
        $phones=$in['phones']??null;
        if (!is_array($phones)||!array_is_list($phones)||count($phones)>200) out(['error'=>'invalid'],400);
        foreach ($phones as $phone) if (!is_string($phone)||strlen($phone)>40) out(['error'=>'invalid'],400);
        $id=(int)$me['id'];
        check_phone_lookup_limit($id);
        $phones=array_values(array_unique(array_filter(array_map('norm_phone',$phones),
            static fn(string $phone): bool=>preg_match('/\A[0-9]{10,15}\z/',$phone)===1)));
        if (!$phones) out(['users'=>[]]);
        $bind=implode(',',array_fill(0,count($phones),'?'));
        $rows=q("select u.* from users u where u.id<>? and u.phone in ($bind)
            and not exists(select 1 from blocks b where (b.user_id=? and b.peer_id=u.id) or (b.user_id=u.id and b.peer_id=?))",
            [$id,...$phones,$id,$id]);
        $matches=[];
        foreach ($rows as $user) {
            $target=(int)$user['id'];
            $audience=privacy_audience(user_preferences($target),'privacy_phone_find');
            if (audience_allows($audience,$audience==='contacts'&&has_user_contact($target,$id))) {
                $matches[]=profile($user,$id);
            }
        }
        out(['users'=>$matches]);
    }
    if (!in_array($action,['android_push_config','android_push_subscribe','android_push_unsubscribe','android_push_test'],true)) return;
    $session=(string)$in['token'];
    if ($action==='android_push_config') {
        $setup=android_push_setup();
        $registered=(bool)q('select 1 from android_push_subscriptions where session_token=?',[$session])->fetchColumn();
        out(['available'=>$setup['code']==='ready','code'=>$setup['code'],'registered'=>$registered]);
    }
    if ($action==='android_push_test') test_android_push($session,(int)$me['id']);
    if ($action==='android_push_unsubscribe') {
        q('delete from android_push_subscriptions where session_token=?',[$session]);
        out(['ok'=>true]);
    }
    if (android_push_credentials()===null) out(['error'=>'push_unavailable'],503);
    $token=$in['registration_token']??'';
    if (!is_string($token)||!preg_match('/\A[A-Za-z0-9_:\-]{32,4096}\z/',$token)) out(['error'=>'invalid'],400);
    group_transaction(static function()use($token,$session) {
        q('delete from android_push_subscriptions where session_token=? and token<>?',[$session,$token]);
        q('insert into android_push_subscriptions(token,session_token)
            select ?,token from sessions where token=?
            on conflict(token) do update set session_token=excluded.session_token',[$token,$session]);
    });
    out(['ok'=>true]);
}

function android_push_setup(): array {
    static $setup=null;
    if ($setup!==null) return $setup;
    if (!extension_loaded('curl')||!extension_loaded('openssl')) return $setup=['code'=>'php_extensions'];
    $documentRoot=$_SERVER['DOCUMENT_ROOT']??'';
    $web=$documentRoot!==''?realpath($documentRoot):false;
    $file=getenv('PAYA_FCM_CREDENTIALS')?:($_SERVER['PAYA_FCM_CREDENTIALS']??'');
    if ($file==='') $file=$web?dirname($web).'/.paya-firebase-service-account.json':'';
    if (!$file) return $setup=['code'=>'credentials_missing'];
    $path=realpath($file);
    if (!$path) return $setup=['code'=>'credentials_missing'];
    if ($web&&str_starts_with($path,rtrim($web,DIRECTORY_SEPARATOR).DIRECTORY_SEPARATOR)) return $setup=['code'=>'credentials_public_path'];
    if (!is_file($path)||!is_readable($path)||filesize($path)>32768) return $setup=['code'=>'credentials_unreadable'];
    $contents=@file_get_contents($path);
    if ($contents===false) return $setup=['code'=>'credentials_unreadable'];
    $config=json_decode($contents,true);
    if (($config['type']??'')!=='service_account'||!is_string($config['client_email']??null)||
        !is_string($config['private_key']??null)||!openssl_pkey_get_private($config['private_key'])) {
        return $setup=['code'=>'credentials_invalid'];
    }
    if (($config['project_id']??'')!=='paya-aeba4') return $setup=['code'=>'credentials_wrong_project'];
    return $setup=['code'=>'ready','credentials'=>$config];
}

function android_push_credentials(): ?array {
    return android_push_setup()['credentials']??null;
}

function android_push_base64(string $bytes): string {
    return rtrim(strtr(base64_encode($bytes),'+/','-_'),'=');
}

function android_push_request(string $url,string $body,array $headers): array {
    $request=curl_init($url);
    curl_setopt_array($request,[CURLOPT_POST=>true,CURLOPT_POSTFIELDS=>$body,CURLOPT_HTTPHEADER=>$headers,
        CURLOPT_RETURNTRANSFER=>true,CURLOPT_FOLLOWLOCATION=>false,CURLOPT_CONNECTTIMEOUT=>2,CURLOPT_TIMEOUT=>4]);
    $response=curl_exec($request);
    return [is_string($response)?(json_decode($response,true)?:[]):[],curl_getinfo($request,CURLINFO_RESPONSE_CODE)];
}

function android_push_access_token(array $config): array {
    $account=$config['client_email'];
    $cached=q('select access_token from android_push_oauth where account=? and expires_at>?',[$account,time()+60])->fetchColumn();
    if ($cached) return ['code'=>'ready','access'=>$cached];
    $audience='https://oauth2.googleapis.com/token';
    $now=time();
    $jwt=android_push_base64('{"alg":"RS256","typ":"JWT"}').'.'.android_push_base64(json_encode([
        'iss'=>$account,'scope'=>'https://www.googleapis.com/auth/firebase.messaging','aud'=>$audience,
        'iat'=>$now,'exp'=>$now+3600,
    ],JSON_THROW_ON_ERROR));
    if (!openssl_sign($jwt,$signature,$config['private_key'],OPENSSL_ALGO_SHA256)) return ['code'=>'credentials_invalid'];
    [$response,$status]=android_push_request($audience,http_build_query([
        'grant_type'=>'urn:ietf:params:oauth:grant-type:jwt-bearer','assertion'=>$jwt.'.'.android_push_base64($signature),
    ]),['Content-Type: application/x-www-form-urlencoded']);
    if (!$status) return ['code'=>'oauth_connection'];
    if ($status!==200||empty($response['access_token'])) return ['code'=>'oauth_rejected'];
    q('insert into android_push_oauth(account,access_token,expires_at) values(?,?,?)
        on conflict(account) do update set access_token=excluded.access_token,expires_at=excluded.expires_at',
        [$account,$response['access_token'],$now+min(3600,(int)($response['expires_in']??3600))]);
    return ['code'=>'ready','access'=>$response['access_token']];
}

function android_push_message_request(array $config,string $access,string $token,array $payload): CurlHandle {
    $request=curl_init('https://fcm.googleapis.com/v1/projects/'.$config['project_id'].'/messages:send');
    curl_setopt_array($request,[CURLOPT_POST=>true,CURLOPT_RETURNTRANSFER=>true,CURLOPT_FOLLOWLOCATION=>false,
        CURLOPT_CONNECTTIMEOUT=>3,CURLOPT_TIMEOUT=>6,
        CURLOPT_HTTPHEADER=>['Content-Type: application/json','Authorization: Bearer '.$access],
        CURLOPT_POSTFIELDS=>json_encode(['message'=>['token'=>$token,'data'=>array_map('strval',$payload),
            'android'=>['priority'=>'high','ttl'=>'300s','restricted_package_name'=>'app.paya.messenger']]],JSON_THROW_ON_ERROR),
    ]);
    return $request;
}

function android_push_result(int $status,array $response): string {
    if ($status===200&&!empty($response['name'])) return 'accepted';
    if (!$status) return 'fcm_connection';
    foreach ($response['error']['details']??[] as $detail) {
        if (($detail['errorCode']??'')==='UNREGISTERED') return 'unregistered';
        if (($detail['errorCode']??'')==='SENDER_ID_MISMATCH') return 'sender_mismatch';
    }
    return match ($status) {
        401,403=>'fcm_access_denied',
        429=>'fcm_quota',
        500,502,503,504=>'fcm_busy',
        default=>'fcm_rejected',
    };
}

function test_android_push(string $session,int $account): never {
    $setup=android_push_setup();
    if ($setup['code']!=='ready') out(['code'=>$setup['code']]);
    $token=q('select token from android_push_subscriptions where session_token=?',[$session])->fetchColumn();
    if (!$token) out(['code'=>'not_registered']);
    $now=time();
    $attempt=q('insert into phone_lookup_limits(source,window_at,attempts) values(?,?,1)
        on conflict(source) do update set window_at=excluded.window_at where phone_lookup_limits.window_at<=?',
        ['android-push-test:'.$account,$now,$now-20]);
    if (!$attempt->rowCount()) out(['code'=>'test_rate_limit']);
    $config=$setup['credentials'];
    $auth=android_push_access_token($config);
    if (empty($auth['access'])) out(['code'=>$auth['code']]);
    $request=android_push_message_request($config,$auth['access'],$token,
        ['peer'=>$account,'account'=>$account,'id'=>$now,'kind'=>'message']);
    $body=curl_exec($request);
    $code=android_push_result((int)curl_getinfo($request,CURLINFO_RESPONSE_CODE),
        is_string($body)?(json_decode($body,true)?:[]):[]);
    if ($code==='unregistered') q('delete from android_push_subscriptions where token=? and session_token=?',[$token,$session]);
    out(['code'=>$code]);
}

function deliver_android_pushes(array $ids): void {
    $config=android_push_credentials();
    if (!$config) return;
    $alerts=message_push_alerts($ids,true);
    if (!$alerts) return;
    $auth=android_push_access_token($config);
    if (empty($auth['access'])) {
        log_error('Android Push OAuth: '.$auth['code']);
        return;
    }
    $requests=curl_multi_init();
    $active=[];
    foreach ($alerts as $token=>$alert) {
        $request=android_push_message_request($config,$auth['access'],$token,$alert['payload']);
        curl_multi_add_handle($requests,$request);
        $active[]=['handle'=>$request,'token'=>$token,'session'=>$alert['subscription']['session_token']];
    }
    do {
        $status=curl_multi_exec($requests,$running);
        if ($running&&$status===CURLM_OK&&curl_multi_select($requests)===-1) usleep(1000);
    } while ($running&&$status===CURLM_OK);
    foreach ($active as $entry) {
        $request=$entry['handle'];
        $response=json_decode(curl_multi_getcontent($request)?:'{}',true);
        $code=android_push_result((int)curl_getinfo($request,CURLINFO_RESPONSE_CODE),$response?:[]);
        if ($code==='unregistered') q('delete from android_push_subscriptions where token=? and session_token=?',[$entry['token'],$entry['session']]);
        elseif ($code!=='accepted') log_error('Android Push FCM: '.$code);
        curl_multi_remove_handle($requests,$request);
    }
    curl_multi_close($requests);
}
