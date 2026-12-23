-- Phone-based accounts + profiles (name, @username, bio, avatar). Replaces the old test tables.
drop table if exists messages;
drop table if exists users;
create table users(
  id integer primary key autoincrement,
  phone text unique not null,
  hash text not null,
  token text not null,
  name text not null default '',
  handle text unique,
  bio text not null default '',
  avatar text not null default '',
  created integer
);
create table messages(
  id integer primary key autoincrement,
  sender_id integer not null,
  receiver_id integer not null,
  text text not null,
  ts integer not null
);
create index im on messages(sender_id, receiver_id, id);
create index imr on messages(receiver_id, id);
