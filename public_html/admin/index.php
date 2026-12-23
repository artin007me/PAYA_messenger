<?php
declare(strict_types=1);

header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header('Referrer-Policy: no-referrer');
header("Content-Security-Policy: default-src 'self'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'");

$private=null;
foreach (array_filter([getenv('MESSENGER_PRIVATE'),dirname(__DIR__,2).'/messenger',dirname($_SERVER['DOCUMENT_ROOT']).'/messenger']) as $path) {
    if (is_file($path.'/src/Admin.php')) {$private=$path;break;}
}
if (!$private) {http_response_code(503);exit('فایل‌های خصوصی پنل پیدا نشدند.');}
require $private.'/src/bootstrap.php';
require $private.'/src/Admin.php';
require $private.'/src/AdminView.php';
define('ADMIN_STYLE_VERSION',filemtime(__DIR__.'/admin.css'));
define('ADMIN_FILES_SCRIPT_VERSION',filemtime(__DIR__.'/files.js'));
define('ADMIN_DIALOG_SCRIPT_VERSION',filemtime(__DIR__.'/details.js'));

$method=$_SERVER['REQUEST_METHOD'];
if (!in_array($method,['GET','POST'],true)) {
    header('Allow: GET, POST');
    http_response_code(405);
    exit;
}
$credentials=admin_credentials();
$secure=!in_array(strtolower((string)($_SERVER['HTTPS']??'')),['','off','0'],true);
$local=PHP_SAPI==='cli-server'&&in_array($_SERVER['REMOTE_ADDR']??'',['127.0.0.1','::1'],true);
$locked='';
if (!$secure&&!$local) {
    http_response_code(403);
    $locked='پنل مدیریت فقط از طریق HTTPS باز می‌شود.';
} elseif ($credentials['username']===''||empty(password_get_info($credentials['hash'])['algo'])) {
    http_response_code(503);
    $locked='ورود مدیر هنوز تنظیم نشده است. پیکربندی خصوصی را طبق راهنمای نصب کامل کنید.';
}

$signedIn=false;
$loginError='';
$flash='';
$data=null;
$view=admin_input($_GET,'view',16)?:'overview';
if (!in_array($view,['overview','users','files','user','messages','rooms','media','confirm','confirm_files','avatars','avatar_image','confirm_avatar'],true)) $view='overview';
$nav=in_array($view,['users','user'],true)?'users':(in_array($view,['files','media','confirm','confirm_files','avatars','avatar_image','confirm_avatar'],true)?'files':'overview');
$id=admin_id($_GET,'id');
$subject=admin_input($_GET,'subject',10);
$query=trim(mb_substr(admin_input($_GET,'q',400),0,100));
$filter=admin_input($_GET,'kind',20);
$sort=admin_input($_GET,'sort',10);
$page=max(1,admin_id($_GET,'page'));
$fileFilters=array_filter(['q'=>$query,'kind'=>$filter,'sort'=>$sort,'page'=>$page>1?$page:null],static fn($value): bool=>$value!==null&&$value!=='');
$fromFiles=admin_input($_GET,'from',5)==='files';
$filesUrl=admin_url('files',$fileFilters);
$avatarsUrl=admin_url('avatars',$fileFilters);
$range=admin_id($_GET,'range');
$range=in_array($range,[7,14,30],true)?$range:7;
$section=admin_input($_GET,'section',16);
$sections=admin_user_sections();
$section=isset($sections[$section])?$section:'';
$fragment=admin_input($_GET,'fragment',1)==='1';
if ($fragment&&$locked!=='') exit;
if ($locked==='') {
    admin_start_session($secure);
    $signedIn=admin_signed_in($credentials);
    if ($fragment) {
        session_write_close();
        if ($method!=='GET') {header('Allow: GET');http_response_code(405);exit;}
        if (!$signedIn) {http_response_code(401);exit;}
        $user=$view==='user'&&$section!==''?admin_user_detail($id):null;
        if (!$user) {http_response_code(404);exit;}
        admin_user_section_view($user,$section,admin_user_section($user['user'],$section,$page));
        exit;
    }
    if ($view==='avatar_image') {
        session_write_close();
        header('Cache-Control: no-store');
        if ($method!=='GET') {header('Allow: GET');http_response_code(405);exit;}
        if (!$signedIn) {http_response_code(401);exit;}
        $record=admin_avatar_detail($subject,$id,true);
        $image=$record&&(int)$record['profile_version']===admin_id($_GET,'version')
            ?profile_avatar_image($record['avatar']):null;
        if (!$image) {http_response_code(404);exit;}
        header('Content-Type: '.$image['mime']);
        header('Content-Length: '.strlen($image['bytes']));
        echo $image['bytes'];
        exit;
    }
    if ($method==='POST') {
        $csrf=admin_input($_POST,'csrf',64);
        $action=admin_input($_POST,'action',32);
        if (!hash_equals($_SESSION['csrf'],$csrf)) {
            http_response_code(403);
            $loginError='اعتبار این فرم پایان یافته است. صفحه را تازه کنید.';
        } elseif ($action==='login'&&!$signedIn) {
            $loginError=admin_login($credentials,trim(admin_input($_POST,'username',120)),admin_input($_POST,'password',1024));
            if ($loginError==='') admin_redirect('?view=overview');
            http_response_code(401);
        } elseif ($action==='logout'&&$signedIn) {
            $_SESSION=[];
            session_destroy();
            $cookie=session_get_cookie_params();
            setcookie(session_name(),'',[
                'expires'=>time()-86400,'path'=>$cookie['path'],'secure'=>$cookie['secure'],
                'httponly'=>true,'samesite'=>'Strict',
            ]);
            admin_redirect('?');
        } elseif ($action==='delete_media'&&$signedIn) {
            $target=admin_id($_POST,'id');
            // Release the session lock while storage and the database are updated.
            session_write_close();
            $result=admin_remove_media($target,$credentials['username']);
            admin_start_session($secure);
            if (admin_signed_in($credentials)) {
                $_SESSION['flash']=!$result['found']?'فایل پیدا نشد.':($result['purged']
                    ?'فایل از فضای میزبانی حذف شد.'
                    :'دسترسی به فایل قطع شد. حذف از دیسک در انتظار تلاش مجدد است.');
            }
            admin_redirect($fromFiles?$filesUrl:admin_url('media',['id'=>$target]));
        } elseif ($action==='delete_files'&&$signedIn) {
            $targets=admin_media_ids($_POST['ids']??null);
            if (!$targets) {
                http_response_code(422);
                $loginError='فایل‌های انتخاب‌شده معتبر نیستند. دوباره از فهرست فایل‌ها انتخاب کنید.';
            } else {
                session_write_close();
                $result=admin_remove_selected_media($targets,$credentials['username']);
                admin_start_session($secure);
                if (admin_signed_in($credentials)) {
                    $summary=[admin_num($result['purged']).' فایل از دیسک حذف شد.'];
                    if ($result['pending']) $summary[]=admin_num($result['pending']).' فایل در انتظار حذف از دیسک است.';
                    if ($result['failed']) $summary[]=admin_num($result['failed']).' فایل حذف نشد یا پیدا نشد.';
                    $_SESSION['flash']=implode(' ',$summary);
                }
                admin_redirect($filesUrl);
            }
        } elseif ($action==='delete_avatar'&&$signedIn) {
            $target=admin_id($_POST,'id');
            $version=admin_id($_POST,'version');
            $targetSubject=admin_input($_POST,'subject',10);
            if (!$target||!$version||!in_array($targetSubject,['user','group','channel'],true)) {
                http_response_code(422);
                $loginError='عکس انتخاب‌شده معتبر نیست. دوباره از فهرست عکس‌های پروفایل انتخاب کنید.';
            } else {
                session_write_close();
                $result=admin_remove_avatar($targetSubject,$target,$version,$credentials['username']);
                admin_start_session($secure);
                if (admin_signed_in($credentials)) {
                    $_SESSION['flash']=match($result) {
                        'deleted'=>'عکس پروفایل حذف شد.',
                        'stale'=>'عکس یا پروفایل تغییر کرده است. دوباره عکس فعلی را بررسی کنید.',
                        default=>'این عکس دیگر در پروفایل وجود ندارد.',
                    };
                }
                admin_redirect($avatarsUrl);
            }
        } else {
            http_response_code(403);
            $loginError='انجام این عملیات نیاز به ورود مدیر دارد.';
        }
    }
    if ($signedIn) {
        $flash=$_SESSION['flash']??'';
        unset($_SESSION['flash']);
        $csrf=$_SESSION['csrf'];
        session_write_close();
        $data=match($view) {
            'overview'=>admin_overview($range),
            'users','files'=>admin_list($view,$query,$filter,$sort,$page),
            'user'=>admin_user_detail($id),
            'messages'=>admin_message_list($page),
            'rooms'=>admin_room_list($filter,$page),
            'media','confirm'=>admin_media_detail($id),
            'confirm_files'=>admin_selected_media(admin_media_ids($_GET['ids']??null)),
            'avatars'=>admin_avatar_list($query,$filter,$sort,$page),
            'confirm_avatar'=>admin_avatar_detail($subject,$id),
        };
        if ($data===null) http_response_code(404);
    } else {
        $csrf=$_SESSION['csrf'];
        session_write_close();
    }
}

admin_head($signedIn?'مدیریت PAYA':'ورود مدیر PAYA',$signedIn,$csrf??'');
if (!$signedIn) {
    admin_login_view($locked,$loginError,$csrf??'');
} else {
    ?><div class="shell">
    <?php admin_navigation($nav,'sidebar'); ?>
    <main id="main" class="workspace">
      <?php if ($flash!==''): ?><p class="notice" role="status"><?= ah($flash) ?></p><?php endif ?>
      <?php if ($loginError!==''): ?><p class="notice error" role="alert"><?= ah($loginError) ?></p><?php endif ?>
      <?php
      if ($data===null) {
          ?><section class="panel empty"><h1>این مورد پیدا نشد</h1><a class="button" href="<?= ah(admin_url($nav)) ?>">بازگشت به فهرست</a></section><?php
      } else {
          match($view) {
              'overview'=>admin_overview_view($data),
              'users','files'=>admin_list_view($view,$data,$query,$filter,$sort),
              'user'=>admin_user_view($data,$section,$page),
              'messages'=>admin_messages_page($data),
              'rooms'=>admin_rooms_page($data,$filter),
              'media'=>admin_media_view($data),
              'confirm'=>admin_confirm_view($data,$csrf,$fromFiles?$filesUrl:null),
              'confirm_files'=>admin_confirm_files_view($data,$csrf,$filesUrl),
              'avatars'=>admin_avatars_view($data,$query,$filter,$sort),
              'confirm_avatar'=>admin_confirm_avatar_view($data,$csrf,$avatarsUrl),
          };
      } ?>
    </main>
    <?php admin_navigation($nav,'dock'); ?>
    </div><?php
}
?></body></html>
