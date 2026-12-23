-- Additive migration. Existing accounts, messages and read receipts are retained.
alter table users add column profile_version integer not null default 1;
alter table users add column last_seen integer not null default 0;
alter table messages add column edited_at integer not null default 0;
alter table messages add column reply_to integer;
alter table messages add column forwarded_from text;
alter table messages add column media_id integer;
alter table messages add column expires_at integer not null default 0;
create index messages_expiry on messages(expires_at) where expires_at>0;
create table chat_state(
 user_id integer not null, peer_id integer not null,
 pinned integer not null default 0, archived integer not null default 0,
 muted_until integer not null default 0, unread integer not null default 0,
 cleared_upto integer not null default 0, deleted_upto integer not null default 0,
 deleted integer not null default 0,
 primary key(user_id,peer_id)
);
create table hidden_messages(user_id integer not null,message_id integer not null,primary key(user_id,message_id));
create table blocks(user_id integer not null,peer_id integer not null,primary key(user_id,peer_id));
create table chat_timers(peer_a integer not null,peer_b integer not null,seconds integer not null default 0,primary key(peer_a,peer_b));
create table reactions(message_id integer not null,user_id integer not null,emoji text not null,primary key(message_id,user_id));
create table typing(user_id integer not null,peer_id integer not null,until_ts integer not null,primary key(user_id,peer_id));
create table user_settings(user_id integer primary key,data text not null default '{}');
create table contacts(user_id integer not null,peer_id integer not null,primary key(user_id,peer_id));
create table chat_groups(id integer primary key autoincrement,name text not null,kind text not null default 'group',owner_id integer not null,created integer not null);
create table group_members(group_id integer not null,user_id integer not null,primary key(group_id,user_id));
create index group_members_user on group_members(user_id,group_id);
create table media(id integer primary key autoincrement,owner_id integer not null,path text not null,mime text not null,name text not null,size integer not null,kind text not null,created integer not null);
create table events(id integer primary key autoincrement,user_id integer not null,kind text not null,data text not null,created integer not null);
create index events_user on events(user_id,id);
create table sessions(token text primary key,user_id integer not null,label text not null,created integer not null,last_seen integer not null);
insert into sessions(token,user_id,label,created,last_seen) select token,id,'Existing session',coalesce(created,0),0 from users where token is not null;
create table message_pins(user_id integer not null,peer_id integer not null,message_id integer not null,primary key(user_id,peer_id));
