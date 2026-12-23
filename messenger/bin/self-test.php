<?php
// Run: php messenger/bin/self-test.php
// Uses an isolated temporary database; never reads or changes the live chat DB.
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
if (($argv[1]??'')==='--action') {
    require dirname(__DIR__).'/src/bootstrap.php';
    $GLOBALS['cfg']['db_path']=$argv[2];
    $input=json_decode(base64_decode($argv[4]),true);
    run_action($argv[3],$input);
}
if (!extension_loaded('pdo_sqlite')||!extension_loaded('mbstring')||!function_exists('proc_open')) {
    fwrite(STDERR,"Requires PHP CLI, pdo_sqlite, mbstring and proc_open.\n");exit(1);
}
$dir=sys_get_temp_dir().'/messenger-test-'.bin2hex(random_bytes(8));mkdir($dir,0700);$database=$dir.'/test.db';$checks=0;
function request_action(string $action,array $input=[]): array {
    global $database;
    $command=[PHP_BINARY,__FILE__,'--action',$database,$action,base64_encode(json_encode($input))];
    $process=proc_open($command,[0=>['pipe','r'],1=>['pipe','w'],2=>['pipe','w']],$pipes);
    if (!is_resource($process)) throw new RuntimeException('Cannot launch isolated test process.');
    fclose($pipes[0]);$output=stream_get_contents($pipes[1]);$errors=stream_get_contents($pipes[2]);fclose($pipes[1]);fclose($pipes[2]);$status=proc_close($process);
    $result=json_decode($output,true);if ($status!==0||!is_array($result)) throw new RuntimeException($action.' failed: '.$output.' '.$errors);
    return $result;
}
function check(bool $condition,string $label): void {global $checks;if(!$condition)throw new RuntimeException($label);$checks++;echo 'PASS '.$label."\n";}
function has_message(array $sync,int $id): bool {foreach($sync['m']as$m)if($m['id']===$id)return true;return false;}
try {
    $tokens=[];$ids=[];
    foreach ([1,2,3]as$n) {
        $r=request_action('register',['phone'=>'0910000000'.$n,'password'=>'Test-password-123']);
        $tokens[$n]=$r['token'];$me=request_action('me',['token'=>$tokens[$n]]);$ids[$n]=$me['me']['id'];
        request_action('update_profile',['token'=>$tokens[$n],'name'=>'Test '.$n,'handle'=>'testuser'.$n]);
    }
    $a=['token'=>$tokens[1]];$b=['token'=>$tokens[2]];$c=['token'=>$tokens[3]];
    $m=request_action('send',$b+['to'=>$ids[1],'text'=>'First message']);
    $sync=request_action('sync',$a);
    check(has_message($sync,$m['id']),'first incoming message is delivered without a reply');
    check(!has_message(request_action('sync',$c),$m['id']),'unrelated account cannot read direct messages');
    check(!request_action('sync',$a+['after'=>$m['id']])['m'],'incremental message cursor');
    request_action('read',$a+['peer'=>$ids[2],'upto'=>$m['id']]);$reads=request_action('sync',$b)['reads'];
    check((int)$reads[0]['last_id']===$m['id'],'read receipt is retained without mutating the last message');
    request_action('edit',$b+['id'=>$m['id'],'text'=>'Edited']);$sync=request_action('sync',$a+['after'=>$m['id']]);
    check(count($sync['events'])>0&&$sync['events'][0]['data']['message']['text']==='Edited','edit updates are synchronized');
    request_action('delete_messages',$a+['ids'=>[$m['id']],'both'=>false]);
    check(!has_message(request_action('sync',$a),$m['id'])&&has_message(request_action('sync',$b),$m['id']),'delete for me is isolated');
    $m2=request_action('send',$b+['to'=>$ids[1],'text'=>'Both sides']);request_action('delete_messages',$a+['ids'=>[$m2['id']],'both'=>true]);
    check(!has_message(request_action('sync',$b),$m2['id']),'recipient may delete a direct message for both sides');
    request_action('block',$a+['peer'=>$ids[2],'blocked'=>true]);$denied=request_action('send',$b+['to'=>$ids[1],'text'=>'Must be blocked']);
    check(($denied['error']??'')==='blocked','blocking is enforced by the server');
    request_action('block',$a+['peer'=>$ids[2],'blocked'=>false]);
    $g=request_action('group_create',$a+['name'=>'Team','kind'=>'group','members'=>[$ids[2]]]);$gm=request_action('send',$b+['to'=>$g['peer'],'text'=>'Group']);
    check(has_message(request_action('sync',$a),$gm['id'])&&!has_message(request_action('sync',$c),$gm['id']),'group history is restricted to members');
    request_action('group_update',$a+['peer'=>$g['peer'],'remove'=>$ids[2]]);
    check(!has_message(request_action('sync',$b),$gm['id']),'removed members cannot sync their previous group messages');
    $channel=request_action('group_create',$a+['name'=>'News','kind'=>'channel','members'=>[$ids[2]]]);$denied=request_action('send',$b+['to'=>$channel['peer'],'text'=>'Not permitted']);
    check(($denied['error']??'')==='read_only','only channel owner can publish');
    request_action('timer',$a+['peer'=>$ids[2],'seconds'=>86400]);$timed=request_action('send',$b+['to'=>$ids[1],'text'=>'Timed']);
    check($timed['expires_at']===$timed['ts']+86400,'auto-delete applies to new messages');
    request_action('react',$a+['id'=>$timed['id'],'emoji'=>'👍']);$sync=request_action('sync',$b);
    $reaction=false;foreach($sync['m']as$x)if($x['id']===$timed['id'])$reaction=count($x['reactions'])===1;
    check($reaction,'reactions are stored and synchronized');
    request_action('chat_state',$a+['peer'=>$ids[2],'pinned'=>true,'archived'=>true,'muted_until'=>2147483647]);$state=request_action('sync',$a)['states'];
    $found=false;foreach($state as$x)if((int)$x['peer_id']===$ids[2])$found=(int)$x['archived']===1&&(int)$x['pinned']===1;
    check($found,'chat settings survive a new request');
    $new=request_action('login',['phone'=>'09100000001','password'=>'Test-password-123']);$sessions=request_action('sessions',$a)['sessions'];
    check(count($sessions)===2&&!array_key_exists('token',$sessions[0]),'session list never exposes authentication tokens');
    foreach($sessions as$session)if(!$session['current'])request_action('revoke_session',$a+['key'=>$session['key']]);
    check((request_action('me',['token'=>$new['token']])['error']??'')==='auth','terminated browser session loses access');
    echo $checks." checks passed. Live storage was not modified.\n";
} catch(Throwable $error) {fwrite(STDERR,'FAIL '.$error->getMessage()."\n");$failed=true;}
foreach(glob($dir.'/*')as$file)unlink($file);rmdir($dir);exit(!empty($failed)?1:0);
