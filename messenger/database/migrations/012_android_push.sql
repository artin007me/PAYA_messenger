create table android_push_subscriptions (
    token text primary key,
    session_token text not null unique
);
create trigger android_push_session_deleted after delete on sessions
begin
    delete from android_push_subscriptions where session_token=old.token;
end;
create table android_push_oauth (
    account text primary key,
    access_token text not null,
    expires_at integer not null
);
