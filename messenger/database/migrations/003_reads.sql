-- Read receipts: user_id has read everything from peer_id up to message last_id
create table if not exists reads(
  user_id integer not null,
  peer_id integer not null,
  last_id integer not null default 0,
  primary key(user_id, peer_id)
);
