alter table chat_groups add column permissions text not null default '{}';
alter table chat_groups add column shared_pin integer not null default 0;
alter table group_members add column send_text integer;
alter table group_members add column send_media integer;
create table group_admins(
 group_id integer not null,
 user_id integer not null,
 rights text not null,
 granted_by integer not null,
 primary key(group_id,user_id)
);
create table group_bans(
 group_id integer not null,
 user_id integer not null,
 primary key(group_id,user_id)
);
create table group_invites(
 token text primary key,
 group_id integer not null,
 creator_id integer not null,
 is_primary integer not null default 0,
 expires_at integer not null default 0,
 usage_limit integer not null default 0,
 uses integer not null default 0,
 revoked_at integer not null default 0,
 created_at integer not null
);
create index group_invites_group on group_invites(group_id,revoked_at,created_at);
create unique index group_primary_invite on group_invites(group_id) where is_primary=1 and revoked_at=0;
create table phone_lookup_limits(
 source text primary key,
 window_at integer not null,
 attempts integer not null
);
