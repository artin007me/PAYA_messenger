alter table media add column deleted_at integer not null default 0;
alter table media add column purged_at integer not null default 0;
create index media_owner on media(owner_id,id);
create index media_status on media(deleted_at,purged_at);
create index messages_media on messages(media_id) where media_id is not null;
create table admin_audit(
 id integer primary key autoincrement,
 action text not null,
 media_id integer not null,
 actor text not null,
 created_at integer not null
);
create index admin_audit_media on admin_audit(media_id,id);
create table admin_login_limits(
 source text primary key,
 window_at integer not null,
 attempts integer not null
);
