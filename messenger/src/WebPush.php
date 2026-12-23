<?php

use GuzzleHttp\Client;
use GuzzleHttp\Psr7\HttpFactory;
use Http\Adapter\Guzzle7\Client as PushAsyncClient;
use Minishlink\WebPush\Subscription;
use Minishlink\WebPush\VAPID;
use Minishlink\WebPush\WebPush;

function push_library_available(): bool {
    if (PHP_VERSION_ID < 80200 || !extension_loaded('curl') || !extension_loaded('openssl')) return false;
    $autoload=MSG_ROOT.'/push/vendor/autoload.php';
    if (!is_file($autoload)) return false;
    require_once $autoload;
    return class_exists(WebPush::class);
}

function push_public_key(): string {
    $key=q('select public_key from web_push_keys where singleton=1')->fetchColumn();
    if ($key) return $key;
    $keys=VAPID::createVapidKeys();
    q('insert or ignore into web_push_keys(singleton,public_key,private_key) values(1,?,?)',
        [$keys['publicKey'],$keys['privateKey']]);
    return q('select public_key from web_push_keys where singleton=1')->fetchColumn();
}

function push_endpoint_valid(string $endpoint): bool {
    if (strlen($endpoint)>2048 || !filter_var($endpoint,FILTER_VALIDATE_URL)) return false;
    $parts=parse_url($endpoint);
    if (($parts['scheme']??'')!=='https' || isset($parts['port']) || isset($parts['user']) ||
        isset($parts['pass']) || isset($parts['fragment'])) return false;
    $host=strtolower($parts['host']??'');
    $path=$parts['path']??'';
    if ($host==='fcm.googleapis.com') return str_starts_with($path,'/fcm/send/');
    if ($host==='updates.push.services.mozilla.com') return str_starts_with($path,'/wpush/');
    return $path!=='' && (str_ends_with($host,'.push.apple.com') || str_ends_with($host,'.notify.windows.com'));
}

function run_web_push_action(string $action,array $in): void {
    if (!in_array($action,['push_config','push_subscribe','push_unsubscribe'],true)) return;
    $token=(string)$in['token'];
    if ($action==='push_config') {
        $endpoint=$in['endpoint']??'';
        $active=is_string($endpoint)&&$endpoint!==''&&q(
            'select 1 from web_push_subscriptions where endpoint=? and session_token=?',[$endpoint,$token]
        )->fetchColumn();
        out(['public_key'=>push_library_available()?push_public_key():null,'active'=>(bool)$active]);
    }
    if ($action==='push_unsubscribe') {
        $endpoint=$in['endpoint']??'';
        if (is_string($endpoint)) q('delete from web_push_subscriptions where endpoint=? and session_token=?',[$endpoint,$token]);
        out(['ok'=>true]);
    }
    if (!push_library_available()) out(['error'=>'push_unavailable'],503);
    $subscription=$in['subscription']??[];
    $endpoint=$subscription['endpoint']??'';
    $public=$subscription['keys']['p256dh']??'';
    $auth=$subscription['keys']['auth']??'';
    if (!is_string($endpoint)||!push_endpoint_valid($endpoint)||
        !is_string($public)||!preg_match('/\A[A-Za-z0-9_-]{87}\z/',$public)||
        !is_string($auth)||!preg_match('/\A[A-Za-z0-9_-]{22}\z/',$auth)) out(['error'=>'invalid'],400);
    $point=base64_decode(strtr($public,'-_','+/'),true);
    $der=hex2bin('3059301306072a8648ce3d020106082a8648ce3d030107034200').$point;
    if (!$point || $point[0]!=="\x04" ||
        !openssl_pkey_get_public("-----BEGIN PUBLIC KEY-----\n".chunk_split(base64_encode($der),64,"\n")."-----END PUBLIC KEY-----")) {
        out(['error'=>'invalid'],400);
    }
    q('insert into web_push_subscriptions(endpoint,session_token,public_key,auth_key,updated_at)
       select ?,token,?,?,? from sessions where token=?
       on conflict(endpoint) do update set session_token=excluded.session_token,updated_at=excluded.updated_at
       where public_key=excluded.public_key and auth_key=excluded.auth_key',[$endpoint,$public,$auth,time(),$token]);
    if (q('select session_token from web_push_subscriptions where endpoint=?',[$endpoint])->fetchColumn()!==$token) {
        out(['error'=>'push_subscription_conflict'],409);
    }
    out(['ok'=>true]);
}

function schedule_message_push(int $messageId): void {
    static $pending=[];
    if (!$pending) register_shutdown_function(static function()use(&$pending){
        if (http_response_code()>=300 || db()->inTransaction() || !$pending) return;
        if (function_exists('fastcgi_finish_request')) fastcgi_finish_request();
        foreach (['deliver_message_pushes','deliver_android_pushes'] as $deliver) {
            try { $deliver($pending); }
            catch (Throwable $e) { log_error($deliver.' failed: '.get_class($e)); }
        }
    });
    $pending[]=$messageId;
}

function message_push_alerts(array $ids,bool $android=false): array {
    $table=$android?'android_push_subscriptions':'web_push_subscriptions';
    $destination=$android?'token':'endpoint';
    $alerts=[];
    foreach ($ids as $id) {
        $message=message_row($id);
        if (!$message || ($message['expires_at'] && $message['expires_at']<=time())) continue;
        $sender=(int)$message['sender_id'];
        $receiver=(int)$message['receiver_id'];
        $peer=$receiver<0?$receiver:$sender;
        $audience=$receiver<0?'s.user_id in (select user_id from group_members where group_id=?)':'s.user_id=?';
        $subscriptions=q("select p.*, s.user_id, u.handle, prefs.data
            from $table p join sessions s on s.token=p.session_token
            join users u on u.id=s.user_id
            left join user_settings prefs on prefs.user_id=s.user_id
            left join chat_state state on state.user_id=s.user_id and state.peer_id=?
            where $audience and s.user_id<>? and coalesce(state.muted_until,0)<=cast(? as integer)
            and not exists(select 1 from blocks b where b.user_id=s.user_id and b.peer_id=?)",
            [$peer,abs($receiver),$sender,time(),$sender]);
        $reply=$receiver<0&&$message['reply_to']?message_row((int)$message['reply_to']):null;
        $handles=[];
        if ($receiver<0&&!$message['forwarded_from']) {
            preg_match_all('~https?://[^\s<>]+|(?<![\p{L}\p{N}\p{M}_.@%+\-])@([a-z][a-z0-9_]{4,31})(?![\p{L}\p{N}\p{M}_])~iu',
                $message['text'],$matches,PREG_SET_ORDER);
            foreach ($matches as $match) if (isset($match[1])) $handles[strtolower($match[1])]=true;
        }
        foreach ($subscriptions as $sub) {
            $preferences=json_decode($sub['data']??'{}',true);
            if (($preferences['notifications']??true)===false || (!$android&&!push_endpoint_valid($sub['endpoint']))) continue;
            $kind=isset($handles[$sub['handle']??''])?'mention':(((int)($reply['sender_id']??0)===(int)$sub['user_id'])?'reply':'message');
            $alert=$alerts[$sub[$destination]]??null;
            if ($alert&&$alert['payload']['kind']!=='message'&&$kind==='message') continue;
            $alerts[$sub[$destination]]=['subscription'=>$sub,'payload'=>[
                'peer'=>$peer,'id'=>$id,'account'=>(int)$sub['user_id'],'kind'=>$kind,
            ]];
        }
    }
    return $alerts;
}

function deliver_message_pushes(array $ids): void {
    $keys=q('select public_key,private_key from web_push_keys where singleton=1')->fetch(PDO::FETCH_ASSOC);
    if (!$keys || !push_library_available()) return;
    $alerts=message_push_alerts($ids);
    if (!$alerts) return;
    $client=new Client(['allow_redirects'=>false,'http_errors'=>false,'connect_timeout'=>2,'timeout'=>4]);
    $factory=new HttpFactory();
    $webPush=new WebPush(['VAPID'=>[
        'subject'=>'https://yadakistore.com/test/sos/public_html/',
        'publicKey'=>$keys['public_key'],'privateKey'=>$keys['private_key'],
    ]],['TTL'=>300,'urgency'=>'high'],$client,$factory,$factory,new PushAsyncClient($client));
    foreach ($alerts as $alert) {
        $sub=$alert['subscription'];
        $subscription=Subscription::create([
            'endpoint'=>$sub['endpoint'],'publicKey'=>$sub['public_key'],'authToken'=>$sub['auth_key'],
            'contentEncoding'=>'aes128gcm',
        ]);
        $webPush->queueNotification($subscription,json_encode($alert['payload'],JSON_THROW_ON_ERROR));
    }
    $webPush->flushPooled(static function($report)use($alerts){
        if (!$report->isSubscriptionExpired()) return;
        $endpoint=$report->getEndpoint();
        $sub=$alerts[$endpoint]['subscription']??null;
        if ($sub) q('delete from web_push_subscriptions where endpoint=? and session_token=? and updated_at=?',
            [$endpoint,$sub['session_token'],$sub['updated_at']]);
    });
}
