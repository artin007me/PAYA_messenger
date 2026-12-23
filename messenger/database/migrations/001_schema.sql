create table if not exists users(
  id integer primary key autoincrement,
  username text unique,
  hash text,
  token text
);
create table if not exists messages(
  id integer primary key autoincrement,
  sender text,
  receiver text,
  text text,
  ts integer
);
create index if not exists im on messages(sender, receiver, id);
