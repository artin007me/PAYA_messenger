create table web_push_keys (
    singleton integer primary key check (singleton = 1),
    public_key text not null,
    private_key text not null
);
create table web_push_subscriptions (
    endpoint text primary key,
    session_token text not null,
    public_key text not null,
    auth_key text not null,
    updated_at integer not null
);
create index web_push_session on web_push_subscriptions(session_token);
create trigger web_push_session_deleted after delete on sessions
begin
    delete from web_push_subscriptions where session_token=old.token;
end;
