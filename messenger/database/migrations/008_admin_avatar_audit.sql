create table admin_avatar_audit(
 id integer primary key autoincrement,
 subject text not null check(subject in ('user','group','channel')),
 subject_id integer not null,
 subject_name text not null,
 bytes integer not null,
 actor text not null,
 created_at integer not null
);
