<?php
function ah($value): string {
    return htmlspecialchars((string)$value,ENT_QUOTES|ENT_SUBSTITUTE,'UTF-8');
}

function admin_input(array $source,string $key,int $max): string {
    $value=$source[$key]??'';
    return is_string($value)?substr($value,0,$max):'';
}

function admin_id(array $source,string $key): int {
    $value=$source[$key]??'';
    return is_string($value)?(filter_var($value,FILTER_VALIDATE_INT,['options'=>['min_range'=>1]])?:0):0;
}

function admin_url(string $view,array $parameters=[]): string {
    return '?'.http_build_query(['view'=>$view]+$parameters,'','&',PHP_QUERY_RFC3986);
}

function admin_redirect(string $to): never {
    header('Location: '.$to,true,303);
    exit;
}

function admin_num($value): string {
    return strtr(number_format((int)$value),['0'=>'۰','1'=>'۱','2'=>'۲','3'=>'۳','4'=>'۴','5'=>'۵','6'=>'۶','7'=>'۷','8'=>'۸','9'=>'۹',','=>'٬']);
}

function admin_bytes($value): string {
    $bytes=max(0,(int)$value);
    $units=['بایت','کیلوبایت','مگابایت','گیگابایت','ترابایت'];
    $unit=0;
    while ($bytes>=1024&&$unit<count($units)-1) {$bytes/=1024;$unit++;}
    $number=number_format($bytes,$unit&&$bytes<100?1:0,'٫','٬');
    return strtr($number,['0'=>'۰','1'=>'۱','2'=>'۲','3'=>'۳','4'=>'۴','5'=>'۵','6'=>'۶','7'=>'۷','8'=>'۸','9'=>'۹']).' '.$units[$unit];
}

function admin_time($value): string {
    if (!(int)$value) return '—';
    if (class_exists('IntlDateFormatter')) {
        static $formatter;
        $formatter??=new IntlDateFormatter('fa_IR@calendar=persian',IntlDateFormatter::MEDIUM,IntlDateFormatter::SHORT,'Asia/Tehran',IntlDateFormatter::TRADITIONAL);
        $formatted=$formatter->format((int)$value);
        if ($formatted!==false) return $formatted;
    }
    return (new DateTimeImmutable('@'.(int)$value))->setTimezone(new DateTimeZone('Asia/Tehran'))->format('Y/m/d H:i');
}

function admin_person($name,$handle,string $fallback='کاربر'): string {
    return $name?:($handle?'@'.$handle:$fallback);
}

function admin_kind(?string $kind): string {
    return [
        'image'=>'تصویر','voice'=>'ویس','audio'=>'صوت','video'=>'ویدیو','file'=>'سند',
        'group'=>'گروه','channel'=>'کانال','avatar'=>'عکس پروفایل','user'=>'کاربر',
    ][$kind??'']??'پیام متنی';
}

function admin_destination($receiver,?string $groupKind,int $sender): string {
    return (int)$receiver<0?admin_kind($groupKind):((int)$receiver===$sender?'پیام‌های ذخیره‌شده':'گفت‌وگوی خصوصی');
}

/*
 * UI glyphs from Phosphor Icons Core 2.1.1 (https://phosphoricons.com/).
 *
 * MIT License
 *
 * Copyright (c) 2023 Phosphor Icons
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
function admin_icon(string $type): string {
    $paths=[
        'overview'=>'<path d="M104,40H56A16,16,0,0,0,40,56v48a16,16,0,0,0,16,16h48a16,16,0,0,0,16-16V56A16,16,0,0,0,104,40Zm0,64H56V56h48v48Zm96-64H152a16,16,0,0,0-16,16v48a16,16,0,0,0,16,16h48a16,16,0,0,0,16-16V56A16,16,0,0,0,200,40Zm0,64H152V56h48v48Zm-96,32H56a16,16,0,0,0-16,16v48a16,16,0,0,0,16,16h48a16,16,0,0,0,16-16V152A16,16,0,0,0,104,136Zm0,64H56V152h48v48Zm96-64H152a16,16,0,0,0-16,16v48a16,16,0,0,0,16,16h48a16,16,0,0,0,16-16V152A16,16,0,0,0,200,136Zm0,64H152V152h48v48Z"/>',
        'users'=>'<path d="M117.25,157.92a60,60,0,1,0-66.5,0A95.83,95.83,0,0,0,3.53,195.63a8,8,0,1,0,13.4,8.74,80,80,0,0,1,134.14,0,8,8,0,0,0,13.4-8.74A95.83,95.83,0,0,0,117.25,157.92ZM40,108a44,44,0,1,1,44,44A44.05,44.05,0,0,1,40,108Zm210.14,98.7a8,8,0,0,1-11.07-2.33A79.83,79.83,0,0,0,172,168a8,8,0,0,1,0-16,44,44,0,1,0-16.34-84.87,8,8,0,1,1-5.94-14.85,60,60,0,0,1,55.53,105.64,95.83,95.83,0,0,1,47.22,37.71A8,8,0,0,1,250.14,206.7Z"/>',
        'files'=>'<path d="M216,72H130.67L102.93,51.2a16.12,16.12,0,0,0-9.6-3.2H40A16,16,0,0,0,24,64V200a16,16,0,0,0,16,16H216.89A15.13,15.13,0,0,0,232,200.89V88A16,16,0,0,0,216,72Zm0,128H40V64H93.33L123.2,86.4A8,8,0,0,0,128,88h88Z"/>',
        'messages'=>'<path d="M168,112a8,8,0,0,1-8,8H96a8,8,0,0,1,0-16h64A8,8,0,0,1,168,112Zm-8,24H96a8,8,0,0,0,0,16h64a8,8,0,0,0,0-16Zm72-8A104,104,0,0,1,79.12,219.82L45.07,231.17a16,16,0,0,1-20.24-20.24l11.35-34.05A104,104,0,1,1,232,128Zm-16,0A88,88,0,1,0,51.81,172.06a8,8,0,0,1,.66,6.54L40,216,77.4,203.53a7.85,7.85,0,0,1,2.53-.42,8,8,0,0,1,4,1.08A88,88,0,0,0,216,128Z"/>',
        'logout'=>'<path d="M120,216a8,8,0,0,1-8,8H48a8,8,0,0,1-8-8V40a8,8,0,0,1,8-8h64a8,8,0,0,1,0,16H56V208h56A8,8,0,0,1,120,216Zm109.66-93.66-40-40a8,8,0,0,0-11.32,11.32L204.69,120H112a8,8,0,0,0,0,16h92.69l-26.35,26.34a8,8,0,0,0,11.32,11.32l40-40A8,8,0,0,0,229.66,122.34Z"/>',
        'back'=>'<path d="M181.66,133.66l-80,80a8,8,0,0,1-11.32-11.32L164.69,128,90.34,53.66a8,8,0,0,1,11.32-11.32l80,80A8,8,0,0,1,181.66,133.66Z"/>',
        'activity'=>'<path d="M240,128a8,8,0,0,1-8,8H204.94l-37.78,75.58A8,8,0,0,1,160,216h-.4a8,8,0,0,1-7.08-5.14L95.35,60.76,63.28,131.31A8,8,0,0,1,56,136H24a8,8,0,0,1,0-16H50.85L88.72,36.69a8,8,0,0,1,14.76.46l57.51,151,31.85-63.71A8,8,0,0,1,200,120h32A8,8,0,0,1,240,128Z"/>',
        'search'=>'<path d="M229.66,218.34l-50.07-50.06a88.11,88.11,0,1,0-11.31,11.31l50.06,50.07a8,8,0,0,0,11.32-11.32ZM40,112a72,72,0,1,1,72,72A72.08,72.08,0,0,1,40,112Z"/>',
        'trash'=>'<path d="M216,48H176V40a24,24,0,0,0-24-24H104A24,24,0,0,0,80,40v8H40a8,8,0,0,0,0,16h8V208a16,16,0,0,0,16,16H192a16,16,0,0,0,16-16V64h8a8,8,0,0,0,0-16ZM96,40a8,8,0,0,1,8-8h48a8,8,0,0,1,8,8v8H96Zm96,168H64V64H192ZM112,104v64a8,8,0,0,1-16,0V104a8,8,0,0,1,16,0Zm48,0v64a8,8,0,0,1-16,0V104a8,8,0,0,1,16,0Z"/>',
        'shield'=>'<path d="M208,40H48A16,16,0,0,0,32,56v56c0,52.72,25.52,84.67,46.93,102.19,23.06,18.86,46,25.26,47,25.53a8,8,0,0,0,4.2,0c1-.27,23.91-6.67,47-25.53C198.48,196.67,224,164.72,224,112V56A16,16,0,0,0,208,40Zm0,72c0,37.07-13.66,67.16-40.6,89.42A129.3,129.3,0,0,1,128,223.62a128.25,128.25,0,0,1-38.92-21.81C61.82,179.51,48,149.3,48,112l0-56,160,0ZM82.34,141.66a8,8,0,0,1,11.32-11.32L112,148.69l50.34-50.35a8,8,0,0,1,11.32,11.32l-56,56a8,8,0,0,1-11.32,0Z"/>',

    ];
    return '<svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" focusable="false">'.($paths[$type]??$paths['files']).'</svg>';
}

function admin_head(string $title,bool $signedIn,string $csrf): void {
    ?>
    <!doctype html>
    <html lang="fa" dir="rtl"><head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
      <meta name="theme-color" content="#1c1b27">
      <title><?= ah($title) ?></title>
      <link rel="icon" href="../assets/images/paya-icon-v2-192.png" sizes="192x192" type="image/png">
      <link rel="stylesheet" href="admin.css?v=<?= ADMIN_STYLE_VERSION ?>">
    </head><body>
    <a class="skip" href="#main">رفتن به محتوای اصلی</a>
    <header class="topbar">
      <a class="brand" href="<?= ah(admin_url('overview')) ?>">
        <img src="../assets/images/paya-icon-v2-192.png" width="44" height="44" alt=""><span><strong>PAYA</strong><small>مدیریت پیام‌رسان</small></span>
      </a>
      <?php if ($signedIn): ?>
        <form method="post"><input type="hidden" name="csrf" value="<?= ah($csrf) ?>"><button class="button quiet" name="action" value="logout"><?= admin_icon('logout') ?><span>خروج</span></button></form>
      <?php endif ?>
    </header>
    <?php
}

function admin_navigation(string $active,string $class): void {
    ?><nav class="<?= ah($class) ?>" aria-label="<?= $class==='dock'?'دسترسی سریع':'ناوبری مدیریت' ?>">
    <?php if ($class==='sidebar'): ?><p>فضای کاری</p><?php endif ?>
    <?php foreach (['overview'=>'نمای کلی','users'=>'کاربران','files'=>'فایل‌ها'] as $name=>$title): ?>
      <a href="<?= ah(admin_url($name)) ?>"<?= $active===$name?' aria-current="page"':'' ?>><?= admin_icon($name) ?><span><?= ah($title) ?></span></a>
    <?php endforeach ?>
    </nav><?php
}

function admin_login_view(string $locked,string $error,string $csrf): void {
    ?><main id="main" class="signin">
      <section class="panel login">
        <span class="icon-tile"><?= admin_icon('shield') ?></span>
        <h1>ورود به مدیریت <bdi dir="ltr">PAYA</bdi></h1>
        <?php if ($locked!==''): ?><p class="notice error" role="alert"><?= ah($locked) ?></p>
        <?php else: ?>
          <?php if ($error!==''): ?><p class="notice error" role="alert"><?= ah($error) ?></p><?php endif ?>
          <form method="post" class="login-form">
            <input type="hidden" name="csrf" value="<?= ah($csrf) ?>">
            <label>نام کاربری مدیر<input dir="ltr" name="username" autocomplete="username" maxlength="120" required></label>
            <label>رمز عبور<input dir="ltr" type="password" name="password" autocomplete="current-password" maxlength="1024" required></label>
            <button class="button primary" name="action" value="login">ورود به پنل</button>
          </form>
        <?php endif ?>
      </section>
    </main><?php
}

function admin_heading(string $title,string $description='',?string $back=null): void {
    ?><header class="page-heading">
      <?php if ($back): ?><a class="back" href="<?= ah(admin_url($back)) ?>"><?= admin_icon('back') ?>بازگشت به فهرست</a><?php endif ?>
      <h1><bdi><?= ah($title) ?></bdi></h1>
      <?php if ($description!==''): ?><p><?= ah($description) ?></p><?php endif ?>
    </header><?php
}

function admin_table_start(string $label,array $headings): void {
    ?><div class="table-wrap" tabindex="0" role="region" aria-label="<?= ah($label) ?>"><table><thead><tr>
      <?php foreach ($headings as $heading=>$title): ?><th scope="col"<?= $heading==='actions'?' class="user-actions"':($heading==='selection'?' class="file-selection"':'') ?>><?= ah($title) ?></th><?php endforeach ?>
    </tr></thead><tbody><?php
}

function admin_table_end(): void {
    ?></tbody></table></div><?php
}

function admin_status(array $row): string {
    if (!(int)$row['deleted_at']) return 'موجود';
    return (int)$row['purged_at']?'حذف شده':'در انتظار حذف از دیسک';
}

function admin_status_view(array $row): void {
    $state=!(int)$row['deleted_at']?'available':((int)$row['purged_at']?'removed':'pending');
    ?><span class="state <?= ah($state) ?>"><?= ah(admin_status($row)) ?></span><?php
}

function admin_short_day(DateTimeImmutable $day): string {
    if (class_exists('IntlDateFormatter')) {
        static $formatter;
        $formatter??=new IntlDateFormatter('fa_IR@calendar=persian',0,0,'Asia/Tehran',IntlDateFormatter::TRADITIONAL,'d MMM');
        $label=$formatter->format($day);
        if ($label!==false) return $label;
    }
    return $day->format('m/d');
}

function admin_activity_chart(array $activity,int $days): void {
    $counts=array_column($activity,'total');
    $peak=max($counts);
    $scale=max(4,(int)ceil($peak/4)*4);
    $width=525;
    $height=128;
    $left=42;
    $top=12;
    $base=$top+$height;
    $points=[];
    foreach ($activity as $index=>$day) {
        $x=$left+(int)round($width*$index/(count($activity)-1));
        $y=$base-(int)round($height*$day['total']/$scale);
        $points[]=[$x,$y];
    }
    $line=implode(' ',array_map(static fn(array $p): string=>implode(',',$p),$points));
    $last=$points[array_key_last($points)];
    $labels=[0,(int)floor((count($points)-1)/2),count($points)-1];
    ?>
    <section class="panel activity-panel">
      <div class="section-head activity-heading">
        <div><h2>روند پیام‌ها</h2><p><?= ah(admin_num(array_sum($counts))) ?> پیام در این بازه</p></div>
        <nav class="ranges" aria-label="بازهٔ نمودار">
          <?php foreach ([7,14,30] as $choice): ?>
            <a href="<?= ah(admin_url('overview',['range'=>$choice])) ?>"<?= $choice===$days?' aria-current="true"':'' ?>><?= ah(admin_num($choice)) ?> روز</a>
          <?php endforeach ?>
        </nav>
      </div>
      <svg class="activity-chart" viewBox="0 0 585 172" role="img" aria-labelledby="activity-title activity-description">
        <title id="activity-title">نمودار تعداد پیام‌های روزانه</title>
        <desc id="activity-description"><?= ah(admin_num($days)) ?> روز اخیر، <?= ah(admin_num(array_sum($counts))) ?> پیام. جزئیات روزانه در جدول زیر نمودار آمده است.</desc>
        <defs>
          <linearGradient id="activity-fill" x1="0" x2="0" y1="0" y2="1" gradientUnits="objectBoundingBox">
            <stop class="activity-fill-start" offset="0"/>
            <stop class="activity-fill-end" offset="1"/>
          </linearGradient>
        </defs>
        <?php for ($tick=0;$tick<=4;$tick++): $y=$base-($height/4)*$tick; ?>
          <line class="axis-line" x1="<?= $left ?>" x2="<?= $left+$width ?>" y1="<?= $y ?>" y2="<?= $y ?>"/>
          <text class="axis-text" x="<?= $left-9 ?>" y="<?= $y+4 ?>" text-anchor="end"><?= ah(admin_num($scale*$tick/4)) ?></text>
        <?php endfor ?>
        <polygon class="activity-area" points="<?= $left ?>,<?= $base ?> <?= ah($line) ?> <?= $last[0] ?>,<?= $base ?>"/>
        <polyline class="activity-line" points="<?= ah($line) ?>"/>
        <circle class="activity-dot" cx="<?= $last[0] ?>" cy="<?= $last[1] ?>" r="3.5"/>
        <?php foreach ($labels as $index): ?>
          <text class="axis-text date-axis" x="<?= $points[$index][0] ?>" y="164" text-anchor="<?= $index===0?'start':($index===count($points)-1?'end':'middle') ?>"><?= ah(admin_short_day($activity[$index]['date'])) ?></text>
        <?php endforeach ?>
      </svg>
      <details class="chart-details"><summary>آمار روزانه</summary>
        <?php admin_table_start('آمار روزانهٔ پیام‌ها',['تاریخ','پیام‌ها']);
        foreach (array_reverse($activity) as $day): ?>
          <tr><td><?= ah(admin_short_day($day['date'])) ?></td><td><?= ah(admin_num($day['total'])) ?></td></tr>
        <?php endforeach;
        admin_table_end(); ?>
      </details>
    </section>
    <?php
}

function admin_overview_view(array $data): void {
    ['stats'=>$stats,'storage'=>$storage,'recentUsers'=>$recent,'largest'=>$largest,'audit'=>$audit,'activity'=>$activity,'days'=>$days]=$data;
    $kinds=$storage['kinds'];
    admin_heading('نمای کلی');
    ?>
    <div class="dashboard-metrics">
      <section class="card kpi">
        <div class="kpi-top"><span class="card-label">کاربران ثبت‌شده</span><span class="icon-tile"><?= admin_icon('users') ?></span></div>
        <strong><?= ah(admin_num($stats['users'])) ?></strong>
        <small><?= ah(admin_num($stats['active'])) ?> فعال در ۲۴ ساعت اخیر</small>
        <a class="text-link" href="<?= ah(admin_url('users')) ?>">همهٔ کاربران <span aria-hidden="true">←</span></a>
      </section>
      <section class="card kpi">
        <div class="kpi-top"><span class="card-label">حجم فایل‌های بارگذاری‌شده</span><span class="icon-tile"><?= admin_icon('files') ?></span></div>
        <strong><?= ah(admin_bytes($storage['bytes'])) ?></strong>
        <small><?= ah(admin_num($storage['files'])) ?> فایل و عکس پروفایل روی هاست</small>
        <div class="storage-links">
          <a class="text-link" href="<?= ah(admin_url('files')) ?>">پیوست‌های پیام</a>
          <a class="text-link" href="<?= ah(admin_url('avatars')) ?>">عکس‌های پروفایل</a>
        </div>
      </section>
    </div>
    <?php if ((int)$stats['pending']): ?><p class="notice">حذف <?= ah(admin_num($stats['pending'])) ?> فایل از دیسک در انتظار تلاش مجدد است. <a href="<?= ah(admin_url('files',['kind'=>'pending'])) ?>">دیدن فایل‌ها</a></p><?php endif ?>
    <div class="dashboard-main">
      <section class="panel recent-panel">
        <div class="section-head"><h2>کاربران تازه</h2><a class="text-link" href="<?= ah(admin_url('users')) ?>">همهٔ کاربران</a></div>
        <?php if (!$recent): ?><p class="empty">هنوز کاربری ثبت نشده است.</p><?php endif ?>
        <ul class="stack recent-users">
          <?php foreach ($recent as $row):
              $name=admin_person($row['name'],$row['handle'],'بدون نام'); ?>
            <li><a href="<?= ah(admin_url('user',['id'=>$row['id']])) ?>">
              <span class="user-initial" aria-hidden="true"><?= ah(mb_substr(ltrim($name,'@'),0,1)) ?></span>
              <span><bdi><?= ah($name) ?></bdi>
                <?php if ($row['handle']): ?><small><bdi>@<?= ah($row['handle']) ?></bdi></small><?php endif ?>
              </span>
              <?php if ((int)$row['created']): ?><time datetime="<?= ah(date(DATE_ATOM,(int)$row['created'])) ?>"><?= ah(admin_time($row['created'])) ?></time><?php endif ?>
            </a></li>
          <?php endforeach ?>
        </ul>
      </section>
      <div class="dashboard-activity">
        <?php admin_activity_chart($activity,$days); ?>
        <div class="quick-metrics">
          <?php foreach ([
              ['همهٔ پیام‌ها','messages',$stats['messages'],[]],
              ['گروه‌ها','rooms',$stats['groups'],['kind'=>'group']],
              ['کانال‌ها','rooms',$stats['channels'],['kind'=>'channel']],
              ['پیوست‌های فعال','files',$stats['files'],[]],
          ] as [$label,$route,$count,$args]): ?>
            <a class="panel report-link" href="<?= ah(admin_url($route,$args)) ?>">
              <span><?= ah($label) ?></span><strong><?= ah(admin_num($count)) ?></strong>
            </a>
          <?php endforeach; ?>
        </div>
      </div>
    </div>
    <div class="dashboard-secondary">
      <section class="panel">
        <div class="section-head"><h2>بزرگ‌ترین فایل‌ها</h2><a class="text-link" href="<?= ah(admin_url('files',['sort'=>'size'])) ?>">همهٔ فایل‌ها</a></div>
        <?php if (!$largest): ?><p class="empty">هنوز فایلی ثبت نشده است.</p><?php endif ?>
        <ul class="stack">
          <?php foreach ($largest as $row): ?>
            <li><a href="<?= ah(admin_url('media',['id'=>$row['id']])) ?>"><bdi><?= ah($row['name']) ?></bdi><small><bdi><?= ah(admin_person($row['owner_name'],$row['owner_handle'])) ?></bdi></small></a><span><?= ah(admin_bytes($row['size'])) ?></span></li>
          <?php endforeach ?>
        </ul>
      </section>
      <section class="panel">
        <div class="section-head"><h2>مصرف فضا بر اساس نوع</h2></div>
        <?php if (!$kinds): ?><p class="empty">هنوز فایلی ثبت نشده است.</p><?php else: ?>
          <div class="storage-chart">
            <?php foreach ($kinds as $kind): $percent=(int)round(100*(int)$kind['bytes']/max(1,(int)$storage['bytes'])); ?>
              <div><p><strong><?= ah(admin_kind($kind['kind'])) ?></strong><span><?= ah(admin_num($kind['files'])) ?> · <?= ah(admin_bytes($kind['bytes'])) ?></span></p>
              <meter min="0" max="100" value="<?= $percent ?>" aria-label="<?= ah(admin_kind($kind['kind'])) ?>"><?= $percent ?>%</meter></div>
            <?php endforeach ?>
          </div>
        <?php endif ?>
      </section>
      <section class="panel">
        <div class="section-head"><h2>حذف‌های مدیریت</h2><a class="text-link" href="<?= ah(admin_url('files',['kind'=>'deleted'])) ?>">فایل‌های حذف‌شده</a></div>
        <?php if (!$audit): ?><p class="empty">مدیر هنوز فایلی حذف نکرده است.</p><?php endif ?>
        <ul class="stack">
          <?php foreach ($audit as $row): ?>
            <li><a href="<?= ah($row['target']==='avatar'?admin_url('avatars'):admin_url('media',['id'=>$row['media_id']])) ?>">
              <bdi><?= ah($row['target']==='avatar'?'عکس پروفایل · '.($row['name']?:'بدون نام'):$row['name']) ?></bdi>
              <small><?= ah($row['actor']) ?> · <?= ah(admin_time($row['created_at'])) ?></small>
            </a><span><?= (int)$row['purged_at']?'حذف شده':'در انتظار' ?></span></li>
          <?php endforeach ?>
        </ul>
      </section>
    </div>
    <footer class="design-credit"><a href="https://www.figma.com/community/file/1292982580121452290/full-dashboard-with-widgets-sidebar-charts-graphs" rel="noreferrer">مرجع طراحی از Giliard Gomes</a> · <a href="https://creativecommons.org/licenses/by/4.0/" rel="noreferrer"><bdi>CC BY 4.0</bdi></a></footer><?php
}

function admin_file_sections(string $current): void {
    ?><nav class="ranges files-sections" aria-label="بخش‌های فایل‌ها">
      <?php foreach (['files'=>'پیوست‌های پیام','avatars'=>'عکس‌های پروفایل'] as $view=>$label): ?>
        <a href="<?= ah(admin_url($view)) ?>"<?= $view===$current?' aria-current="page"':'' ?>><?= ah($label) ?></a>
      <?php endforeach ?>
    </nav><?php
}

function admin_avatar_image_url(array $row): string {
    return admin_url('avatar_image',['subject'=>$row['subject'],'id'=>$row['id'],'version'=>$row['profile_version']]);
}

function admin_avatars_view(array $data,string $search,string $filter,string $sort): void {
    $args=array_filter(['q'=>$search,'kind'=>$filter,'sort'=>$sort],static fn($value): bool=>$value!=='');
    $listArgs=$args+($data['page']>1?['page'=>$data['page']]:[]);
    admin_heading('فایل‌ها','عکس‌های فعال پروفایل کاربران، گروه‌ها و کانال‌ها');
    admin_file_sections('avatars');
    ?><section class="panel">
      <form class="filters" method="get">
        <input type="hidden" name="view" value="avatars">
        <label class="search">جست‌وجو<input name="q" dir="auto" value="<?= ah($search) ?>" maxlength="100" placeholder="نام پروفایل یا مالک"></label>
        <label>نوع پروفایل<select name="kind">
          <?php foreach ([''=>'همهٔ پروفایل‌ها','user'=>'کاربران','group'=>'گروه‌ها','channel'=>'کانال‌ها'] as $key=>$label): ?>
            <option value="<?= ah($key) ?>"<?= $filter===$key?' selected':'' ?>><?= ah($label) ?></option>
          <?php endforeach ?>
        </select></label>
        <label>ترتیب<select name="sort">
          <option value="size">بیشترین حجم</option><option value="name"<?= $sort==='name'?' selected':'' ?>>نام</option>
        </select></label>
        <button class="button primary"><?= admin_icon('search') ?>جست‌وجو</button>
      </form>
      <div class="table-label"><span><?= ah(admin_num($data['total'])) ?> عکس پروفایل</span>
      <?php if ($args): ?><a href="<?= ah(admin_url('avatars')) ?>">پاک کردن فیلترها</a><?php endif ?></div>
      <?php if (!$data['rows']): ?><p class="empty">عکس پروفایلی برای نمایش وجود ندارد.</p>
      <?php else: ?>
        <ul class="avatar-records">
        <?php foreach ($data['rows'] as $row):
            $name=admin_person($row['name'],$row['handle'],'بدون نام');
            $owner=admin_person($row['owner_name'],$row['owner_handle'],'بدون نام');
            $target=['subject'=>$row['subject'],'id'=>$row['id']]; ?>
          <li class="avatar-record">
            <a class="admin-avatar-thumb" href="<?= ah(admin_avatar_image_url($row)) ?>" target="_blank" rel="noopener" aria-label="<?= ah('دیدن عکس '.$name) ?>">
              <img src="<?= ah(admin_avatar_image_url($row)) ?>" alt="" width="45" height="45" loading="lazy" decoding="async">
            </a>
            <div class="avatar-record-info">
              <strong><bdi><?= ah($name) ?></bdi></strong>
              <small><?= ah(admin_kind($row['subject'])) ?> · <a class="text-link" href="<?= ah(admin_url('user',['id'=>$row['owner_id']])) ?>">مالک <bdi><?= ah($owner) ?></bdi></a></small>
            </div>
            <span class="avatar-record-size" title="حجم عکس در دیتابیس"><?= ah(admin_bytes($row['bytes'])) ?></span>
            <a class="button danger" href="<?= ah(admin_url('confirm_avatar',$target+$listArgs)) ?>" aria-label="<?= ah('حذف عکس پروفایل '.$name) ?>">حذف عکس</a>
          </li>
        <?php endforeach ?>
        </ul>
      <?php endif ?>
      <?php if ($data['lastPage']>1): ?>
        <nav class="pagination" aria-label="صفحه‌بندی">
          <?php if ($data['page']>1): ?><a class="button" href="<?= ah(admin_url('avatars',$args+['page'=>$data['page']-1])) ?>">قبلی</a><?php endif ?>
          <span>صفحهٔ <?= ah(admin_num($data['page'])) ?> از <?= ah(admin_num($data['lastPage'])) ?></span>
          <?php if ($data['page']<$data['lastPage']): ?><a class="button" href="<?= ah(admin_url('avatars',$args+['page'=>$data['page']+1])) ?>">بعدی</a><?php endif ?>
        </nav>
      <?php endif ?>
    </section><?php
}

function admin_confirm_avatar_view(array $row,string $csrf,string $back): void {
    $name=admin_person($row['name'],$row['handle'],'بدون نام');
    admin_heading('تأیید حذف عکس پروفایل');
    ?><section class="panel confirmation">
      <div class="avatar-confirm-record">
        <img class="admin-avatar-thumb" src="<?= ah(admin_avatar_image_url($row)) ?>" alt="" width="64" height="64">
        <h2><bdi><?= ah($name) ?></bdi></h2>
      </div>
      <p>با تأیید شما، این عکس از پروفایل <?= ah(admin_kind($row['subject'])) ?> حذف می‌شود. حجم عکس در دیتابیس <?= ah(admin_bytes($row['bytes'])) ?> است.</p>
      <div class="actions">
        <a class="button" href="<?= ah($back) ?>">بازگشت به فهرست</a>
        <form method="post">
          <input type="hidden" name="csrf" value="<?= ah($csrf) ?>">
          <input type="hidden" name="id" value="<?= (int)$row['id'] ?>">
          <input type="hidden" name="subject" value="<?= ah($row['subject']) ?>">
          <input type="hidden" name="version" value="<?= (int)$row['profile_version'] ?>">
          <button type="submit" class="button danger" name="action" value="delete_avatar"><?= admin_icon('trash') ?>حذف عکس پروفایل</button>
        </form>
      </div>
    </section><?php
}

function admin_list_view(string $view,array $data,string $search,string $filter,string $sort): void {
    $users=$view==='users';
    $fileFilters=array_filter(['q'=>$search,'kind'=>$filter,'sort'=>$sort,'page'=>$data['page']>1?$data['page']:null],static fn($value): bool=>$value!==null&&$value!=='');
    $selectable=!$users&&array_filter($data['rows'],static fn(array $row): bool=>!(int)$row['deleted_at']);
    admin_heading($users?'کاربران':'فایل‌ها',$users?'حساب‌ها، مشخصات ثبت‌شده و فعالیت هر کاربر':'پیوست‌های بارگذاری‌شده، مالک فایل و مدیریت فضای ذخیره‌سازی');
    if (!$users) admin_file_sections('files');
    ?><section class="panel">
      <form class="filters" method="get">
        <input type="hidden" name="view" value="<?= ah($view) ?>">
        <label class="search">جست‌وجو<input name="q" dir="auto" value="<?= ah($search) ?>" maxlength="100" placeholder="<?= $users?'نام، نام کاربری یا شماره':'نام فایل یا نام کاربر' ?>"></label>
        <?php if (!$users): ?>
          <label>نوع یا وضعیت
            <select name="kind">
              <?php foreach ([''=>'همهٔ فایل‌های موجود','voice'=>'ویس‌ها','audio'=>'صوت‌ها','image'=>'تصاویر','video'=>'ویدیوها','file'=>'سندها','unused'=>'بدون پیام','pending'=>'در انتظار پاک‌سازی','deleted'=>'حذف‌شده‌ها'] as $key=>$label): ?>
                <option value="<?= ah($key) ?>"<?= $filter===$key?' selected':'' ?>><?= ah($label) ?></option>
              <?php endforeach ?>
            </select>
          </label>
          <label>ترتیب
            <select name="sort">
              <option value="">جدیدترین</option><option value="size"<?= $sort==='size'?' selected':'' ?>>بیشترین حجم</option>
            </select>
          </label>
        <?php endif ?>
        <button class="button primary"><?= admin_icon('search') ?>جست‌وجو</button>
      </form>
      <div class="table-label"><span><?= ah(admin_num($data['total'])) ?> <?= $users?'کاربر':'فایل' ?></span>
      <?php if ($search!==''||$filter!==''||$sort!==''): ?><a href="<?= ah(admin_url($view)) ?>">پاک کردن فیلترها</a><?php endif ?></div>
      <?php if ($selectable): ?>
        <form id="file-bulk-form" class="file-bulk-form" method="get">
          <input type="hidden" name="view" value="confirm_files">
          <?php foreach ($fileFilters as $name=>$value): ?><input type="hidden" name="<?= ah($name) ?>" value="<?= ah($value) ?>"><?php endforeach ?>
          <label class="select-page" data-select-page hidden><input type="checkbox" aria-label="انتخاب همهٔ فایل‌های موجود در این صفحه">انتخاب همهٔ این صفحه</label>
          <div class="bulk-submit" data-bulk-submit>
            <span data-selection-count aria-live="polite"></span>
            <button type="submit" class="button danger"><?= admin_icon('trash') ?>حذف انتخاب‌شده‌ها</button>
          </div>
        </form>
        <script src="files.js?v=<?= ADMIN_FILES_SCRIPT_VERSION ?>" defer></script>
      <?php endif ?>
      <?php if (!$data['rows']): ?><p class="empty">نتیجه‌ای برای نمایش وجود ندارد.</p>
      <?php else:
        admin_table_start($users?'فهرست کاربران':'فهرست فایل‌ها',$users?['کاربر','شماره','آخرین فعالیت','پیام ارسالی','پیوست','actions'=>'عملیات']:['نام فایل','نوع','بارگذار','حجم','تاریخ بارگذاری','وضعیت','selection'=>'انتخاب']);
        foreach ($data['rows'] as $row):
          if ($users):
              $person=admin_person($row['name'],$row['handle'],'بدون نام'); ?>
            <tr>
              <td><strong><bdi><?= ah($person) ?></bdi></strong>
                <?php if ($row['handle']): ?><small dir="ltr">@<?= ah($row['handle']) ?></small><?php endif ?>
              </td>
              <td><bdi><?= ah($row['phone']) ?></bdi></td><td><?= ah(admin_time($row['last_seen'])) ?></td><td><?= ah(admin_num($row['messages'])) ?></td><td><?= ah(admin_num($row['uploads'])) ?></td>
              <td class="user-actions"><a class="button user-detail-link" href="<?= ah(admin_url('user',['id'=>$row['id']])) ?>" aria-label="<?= ah('مشاهدهٔ جزئیات '.$person) ?>">مشاهدهٔ جزئیات</a></td>
            </tr>
          <?php else: ?>
            <tr><td><a class="item-link" href="<?= ah(admin_url('media',['id'=>$row['id']])) ?>"><bdi><?= ah($row['name']) ?></bdi></a></td><td><?= ah(admin_kind($row['kind'])) ?></td>
              <td><a href="<?= ah(admin_url('user',['id'=>$row['owner_id']])) ?>"><bdi><?= ah(admin_person($row['owner_name'],$row['owner_handle'])) ?></bdi></a></td>
              <td><?= ah(admin_bytes($row['size'])) ?></td><td><?= ah(admin_time($row['created'])) ?></td>
              <td><div class="file-row-actions">
                <?php admin_status_view($row); ?>
                <?php if (!(int)$row['purged_at']): ?>
                  <a class="button danger" href="<?= ah(admin_url('confirm',['id'=>$row['id'],'from'=>'files']+$fileFilters)) ?>" aria-label="<?= ah((int)$row['deleted_at']?'تلاش دوباره برای حذف '.$row['name']:'حذف '.$row['name']) ?>"><?= (int)$row['deleted_at']?'تلاش دوباره':'حذف' ?></a>
                <?php endif ?>
              </div></td>
              <td class="file-selection">
                <?php if (!(int)$row['deleted_at']): ?>
                  <input type="checkbox" form="file-bulk-form" name="ids[]" value="<?= (int)$row['id'] ?>" aria-label="<?= ah('انتخاب '.$row['name']) ?>">
                <?php else: ?>—<?php endif ?>
              </td>
            </tr>
          <?php endif;
        endforeach;
        admin_table_end();
      endif;
      if ($data['lastPage']>1):
        $args=['q'=>$search,'kind'=>$filter,'sort'=>$sort]; ?>
        <nav class="pagination" aria-label="صفحه‌بندی">
          <?php if ($data['page']>1): ?><a class="button" href="<?= ah(admin_url($view,$args+['page'=>$data['page']-1])) ?>">قبلی</a><?php endif ?>
          <span>صفحهٔ <?= ah(admin_num($data['page'])) ?> از <?= ah(admin_num($data['lastPage'])) ?></span>
          <?php if ($data['page']<$data['lastPage']): ?><a class="button" href="<?= ah(admin_url($view,$args+['page'=>$data['page']+1])) ?>">بعدی</a><?php endif ?>
        </nav>
      <?php endif ?>
    </section><?php
}

function admin_facts(array $values): void {
    ?><dl class="facts"><?php foreach ($values as $label=>$value): ?><div><dt><?= ah($label) ?></dt><dd><bdi><?= ah($value) ?></bdi></dd></div><?php endforeach ?></dl><?php
}

function admin_user_sections(): array {
    return [
        'sent'=>['پیام‌های ارسالی','messages'],
        'uploads'=>['پیوست‌های فعال','files'],
        'memberships'=>['عضویت‌ها','users'],
        'profile'=>['پروفایل حساب','users'],
        'sessions'=>['نشست‌های فعال','shield'],
        'recent'=>['ارسال‌های اخیر','activity'],
        'rooms'=>['گروه‌ها و کانال‌ها','overview'],
    ];
}

function admin_report_pager(array $data,string $route,array $args=[],bool $inDialog=false): void {
    if ($data['lastPage']<=1) return;
    $attribute=$inDialog?' data-admin-dialog-page':'';
    ?><nav class="pagination" aria-label="صفحه‌بندی">
        <?php if ($data['page']>1): ?><a class="button"<?= $attribute ?> href="<?= ah(admin_url($route,$args+['page'=>$data['page']-1])) ?>">قبلی</a><?php endif ?>
        <span><?= ah(admin_num($data['page'])) ?> از <?= ah(admin_num($data['lastPage'])) ?></span>
        <?php if ($data['page']<$data['lastPage']): ?><a class="button"<?= $attribute ?> href="<?= ah(admin_url($route,$args+['page'=>$data['page']+1])) ?>">بعدی</a><?php endif ?>
    </nav><?php
}

function admin_messages_table(array $data): void {
    if (!$data['rows']) { ?><p class="empty">پیامی ثبت نشده است.</p><?php return; }
    admin_table_start('پیام‌ها',['فرستنده','گیرنده','محتوا','زمان ارسال']);
    foreach ($data['rows'] as $row):
        $sender=admin_person($row['sender_name'],$row['sender_handle'],'کاربر حذف‌شده');
        $room=(int)$row['receiver_id']<0;
        $saved=(int)$row['receiver_id']===(int)$row['sender_id'];
        $recipient=$room?($row['group_name']?:'گفت‌وگوی حذف‌شده'):
            ($saved?'پیام‌های ذخیره‌شده':admin_person($row['receiver_name'],$row['receiver_handle'],'کاربر حذف‌شده'));
        ?>
        <tr>
          <td><a href="<?= ah(admin_url('user',['id'=>$row['sender_id']])) ?>"><bdi><?= ah($sender) ?></bdi></a></td>
          <td>
            <?php if (!$room&&!$saved&&$row['receiver_name']!==null): ?>
              <a href="<?= ah(admin_url('user',['id'=>$row['receiver_id']])) ?>"><bdi><?= ah($recipient) ?></bdi></a>
            <?php else: ?><bdi><?= ah($recipient) ?></bdi><?php endif ?>
            <?php if ($room&&$row['group_kind']): ?><small><?= ah(admin_kind($row['group_kind'])) ?></small><?php endif ?>
          </td>
          <td class="message-report-content">
            <?php if ($row['text']!==''): ?><div dir="auto"><?= ah($row['text']) ?></div><?php endif ?>
            <?php if ($row['file_name']!==null): ?>
              <a href="<?= ah(admin_url('media',['id'=>$row['media_id']])) ?>"><?= ah(admin_kind($row['file_kind'])) ?> · <bdi><?= ah($row['file_name']) ?></bdi></a>
              <?php if ($row['deleted_at']): ?><small>پیوست حذف شده</small><?php endif ?>
            <?php elseif ($row['media_id']): ?><small>پیوست در دسترس نیست.</small><?php endif ?>
          </td>
          <td><?= ah(admin_time($row['ts'])) ?><?php if ($row['edited_at']): ?><small>ویرایش‌شده</small><?php endif ?></td>
        </tr>
    <?php endforeach;
    admin_table_end();
}

function admin_messages_page(array $data): void {
    admin_heading('همهٔ پیام‌ها',admin_num($data['total']).' پیام ثبت‌شده','overview');
    ?><section class="panel"><?php admin_messages_table($data); admin_report_pager($data,'messages'); ?></section><?php
}

function admin_rooms_page(array $data,string $kind): void {
    $kind=$kind==='channel'?'channel':'group';
    $label=$kind==='channel'?'کانال‌ها':'گروه‌ها';
    admin_heading($label,admin_num($data['total']).' مورد ثبت‌شده','overview');
    ?><section class="panel">
      <nav class="report-tabs" aria-label="نوع گفت‌وگو">
        <?php foreach (['group'=>'گروه‌ها','channel'=>'کانال‌ها'] as $key=>$name): ?>
          <a class="button" href="<?= ah(admin_url('rooms',['kind'=>$key])) ?>"<?= $key===$kind?' aria-current="page"':'' ?>><?= ah($name) ?></a>
        <?php endforeach; ?>
      </nav>
      <?php if (!$data['rows']): ?><p class="empty">موردی ثبت نشده است.</p><?php else:
        admin_table_start($label,['نام','مالک','تعداد اعضا','تاریخ ساخت']);
        foreach ($data['rows'] as $row): ?>
          <tr><td><bdi><?= ah($row['name']) ?></bdi></td>
          <td><?php if ($row['owner_name']!==null): ?><a href="<?= ah(admin_url('user',['id'=>$row['owner_id']])) ?>"><bdi><?= ah(admin_person($row['owner_name'],$row['owner_handle'])) ?></bdi></a><?php else: ?>—<?php endif; ?></td>
          <td><?= ah(admin_num($row['members'])) ?></td><td><?= ah(admin_time($row['created'])) ?></td></tr>
        <?php endforeach; admin_table_end();
      endif;
      admin_report_pager($data,'rooms',['kind'=>$kind]); ?>
    </section><?php
}

function admin_user_view(array $data,string $section,int $page): void {
    ['user'=>$user,'stats'=>$stats]=$data;
    $id=(int)$user['id'];
    $labels=admin_user_sections();
    admin_heading(admin_person($user['name'],$user['handle'],'کاربر بدون نام'),'','users');
    ?>
    <div class="user-report-cards">
      <?php
        $counts=['sent'=>admin_num($stats['sent']),'uploads'=>admin_num($stats['uploads']),
            'memberships'=>admin_num($stats['groups']).' عضویت · '.admin_num($stats['contacts']).' مخاطب',
            'sessions'=>admin_num($stats['sessions']),'rooms'=>admin_num($stats['groups'])];
        foreach ($labels as $key=>[$label,$icon]): ?>
          <a class="card report-link" href="<?= ah(admin_url('user',['id'=>$id,'section'=>$key])) ?>" data-user-report="<?= ah($label) ?>">
            <span class="icon-tile"><?= admin_icon($icon) ?></span>
            <strong><?= ah($label) ?></strong>
            <?php if (isset($counts[$key])): ?><small><?= ah($counts[$key]) ?></small><?php endif ?>
          </a>
        <?php endforeach; ?>
    </div>
    <?php if ($section!==''): ?>
      <section class="panel report-fallback"><h2><?= ah($labels[$section][0]) ?></h2>
      <?php admin_user_section_view($data,$section,admin_user_section($user,$section,$page)); ?></section>
    <?php endif; ?>
    <dialog id="user-report-dialog" dir="rtl" aria-labelledby="user-report-title">
      <div class="report-dialog-head">
        <h2 id="user-report-title"></h2>
        <form method="dialog"><button class="button">بستن</button></form>
      </div>
      <div id="user-report-content" class="report-dialog-content"></div>
    </dialog>
    <script src="details.js?v=<?= ADMIN_DIALOG_SCRIPT_VERSION ?>" defer></script>
    <?php
}

function admin_user_section_view(array $record,string $section,array $data): void {
    ['user'=>$user,'stats'=>$stats]=$record;
    $id=(int)$user['id'];
    if ($section==='profile') {
        admin_facts([
            'شناسه'=>admin_num($id),'نام'=>$user['name']?:'—','نام کاربری'=>$user['handle']?'@'.$user['handle']:'—',
            'شماره'=>$user['phone'],'بیو'=>$user['bio']?:'—','تاریخ ثبت‌نام'=>admin_time($user['created']),'آخرین فعالیت'=>admin_time($user['last_seen']),
        ]);
        return;
    }
    if ($section==='sent'||$section==='recent') {
        admin_messages_table($data);
        if ($section==='sent') admin_report_pager($data,'user',['id'=>$id,'section'=>$section],true);
        return;
    }
    if ($section==='memberships') admin_facts(['عضویت در گروه و کانال'=>admin_num($stats['groups']),'مخاطب'=>admin_num($stats['contacts'])]);
    if ($section==='uploads') admin_facts(['حجم پیوست‌های فعال'=>admin_bytes($stats['bytes'])]);
    if (!$data['rows']) { ?><p class="empty">موردی ثبت نشده است.</p><?php return; }
    ?><ul class="stack"><?php foreach ($data['rows'] as $row): ?>
      <li><?php if ($section==='uploads'): ?>
        <a href="<?= ah(admin_url('media',['id'=>$row['id']])) ?>"><bdi><?= ah($row['name']) ?></bdi>
        <small><?= ah(admin_kind($row['kind'])) ?> · <?= ah(admin_time($row['created'])) ?></small></a><span><?= ah(admin_bytes($row['size'])) ?></span>
      <?php elseif ($section==='memberships'): ?>
        <a href="<?= ah(admin_url('user',['id'=>$row['id']])) ?>"><bdi><?= ah(admin_person($row['name'],$row['handle'])) ?></bdi></a>
        <span>مخاطب</span>
      <?php elseif ($section==='sessions'): ?>
        <span><bdi><?= ah($row['label']) ?></bdi><small>ورود <?= ah(admin_time($row['created'])) ?></small></span><span><?= ah(admin_time($row['last_seen'])) ?></span>
      <?php else: ?>
        <span><bdi><?= ah($row['name']) ?></bdi></span><span><?= ah(admin_kind($row['kind'])) ?> · <?= (int)$row['owner_id']===$id?'مالک':($row['admin_id']?'مدیر':'عضو') ?></span>
      <?php endif; ?></li>
    <?php endforeach; ?></ul><?php
    admin_report_pager($data,'user',['id'=>$id,'section'=>$section],true);
}

function admin_media_view(array $data): void {
    ['media'=>$file,'audit'=>$audit,'uses'=>$uses]=$data;
    admin_heading($file['name'],'مشخصات پیوست و سابقهٔ استفاده','files');
    ?><div class="overview-grid">
      <section class="panel">
        <div class="section-head"><h2>اطلاعات فایل</h2><?php admin_status_view($file); ?></div>
        <?php admin_facts([
            'شناسه'=>admin_num($file['id']),'نوع'=>admin_kind($file['kind']),'فرمت'=>$file['mime'],
            'حجم'=>admin_bytes($file['size']),'بارگذاری'=>admin_time($file['created']),
            'تعداد پیام‌های مرتبط'=>admin_num($file['message_count']),
        ]); ?>
        <div class="owner-box"><strong>کاربر بارگذار</strong>
          <a class="text-link" href="<?= ah(admin_url('user',['id'=>$file['owner_id']])) ?>"><bdi><?= ah(admin_person($file['owner_name'],$file['owner_handle'])) ?></bdi></a>
        </div>
      </section>
      <section class="panel"><div class="section-head"><h2>پیام‌های مرتبط اخیر</h2></div>
        <?php if (!$uses): ?><p class="empty">این فایل به پیامی متصل نیست.</p><?php endif ?>
        <ul class="stack"><?php foreach ($uses as $row): ?>
          <li><a href="<?= ah(admin_url('user',['id'=>$row['sender_id']])) ?>"><bdi><?= ah(admin_person($row['sender_name'],$row['sender_handle'])) ?></bdi><small><?= ah(admin_destination($row['receiver_id'],$row['group_kind'],(int)$row['sender_id'])) ?></small></a><span><?= ah(admin_time($row['ts'])) ?></span></li>
        <?php endforeach ?></ul>
      </section>
      <section class="panel deletion"><div class="section-head"><h2>مدیریت فایل</h2></div>
        <?php if ($audit): admin_facts(['مدیر'=>$audit['actor'],'ثبت حذف'=>admin_time($audit['created_at']),
            'حذف از دیسک'=>admin_time($file['purged_at'])]); endif; ?>
        <?php if (!(int)$file['purged_at']): ?>
          <p>با حذف فایل، محتوای پیوست در همهٔ گفت‌وگوهای مرتبط از دسترس خارج می‌شود. متن پیام‌ها باقی می‌ماند.</p>
          <a class="button danger" href="<?= ah(admin_url('confirm',['id'=>$file['id']])) ?>"><?= admin_icon('trash') ?><?= (int)$file['deleted_at']?'تلاش دوباره برای حذف از دیسک':'حذف فایل از هاست' ?></a>
        <?php endif ?>
      </section>
    </div><?php
}

function admin_confirm_view(array $data,string $csrf,?string $filesUrl=null): void {
    $file=$data['media'];
    admin_heading('تأیید حذف فایل');
    ?><section class="panel confirmation">
      <h2><bdi><?= ah($file['name']) ?></bdi></h2>
      <?php if ((int)$file['purged_at']): ?><p>این فایل قبلاً از فضای میزبانی حذف شده است.</p>
      <?php else: ?><p>با تأیید شما فایل <?= ah(admin_bytes($file['size'])) ?> از هاست حذف می‌شود. این فایل در <?= ah(admin_num($file['message_count'])) ?> پیام استفاده شده است. این کار قابل بازگشت نیست.</p><?php endif ?>
      <div class="actions">
        <a class="button" href="<?= ah($filesUrl??admin_url('media',['id'=>$file['id']])) ?>"><?= $filesUrl?'بازگشت به فهرست':'بازگشت به فایل' ?></a>
        <?php if (!(int)$file['purged_at']): ?>
          <form method="post">
            <input type="hidden" name="csrf" value="<?= ah($csrf) ?>">
            <input type="hidden" name="id" value="<?= (int)$file['id'] ?>">
            <button class="button danger" name="action" value="delete_media"><?= admin_icon('trash') ?>حذف قطعی فایل</button>
          </form>
        <?php endif ?>
      </div>
    </section><?php
}

function admin_confirm_files_view(array $files,string $csrf,string $filesUrl): void {
    admin_heading('تأیید حذف گروهی فایل‌ها');
    ?><section class="panel confirmation">
      <?php if ($files): ?>
        <h2><?= ah(admin_num(count($files))) ?> فایل برای حذف</h2>
        <p>با تأیید شما فایل‌های زیر از دیسک حذف می‌شوند. متن پیام‌های مرتبط باقی می‌ماند. حذف فایل‌ها قابل بازگشت نیست.</p>
        <ul class="stack bulk-confirm-list">
          <?php foreach ($files as $file): ?>
            <li><bdi><?= ah($file['name']) ?></bdi><span><?= ah(admin_bytes($file['size'])) ?></span></li>
          <?php endforeach ?>
        </ul>
      <?php else: ?><p>هیچ فایل موجودی برای حذف انتخاب نشده است.</p><?php endif ?>
      <div class="actions">
        <a class="button" href="<?= ah($filesUrl) ?>">بازگشت به فهرست</a>
        <?php if ($files): ?>
          <form method="post">
            <input type="hidden" name="csrf" value="<?= ah($csrf) ?>">
            <?php foreach ($files as $file): ?><input type="hidden" name="ids[]" value="<?= (int)$file['id'] ?>"><?php endforeach ?>
            <button type="submit" class="button danger" name="action" value="delete_files"><?= admin_icon('trash') ?>حذف قطعی فایل‌های انتخاب‌شده</button>
          </form>
        <?php endif ?>
      </div>
    </section><?php
}
