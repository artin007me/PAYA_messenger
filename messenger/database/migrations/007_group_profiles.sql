alter table chat_groups add column bio text not null default '';
alter table chat_groups add column avatar text not null default '';
alter table chat_groups add column profile_version integer not null default 1;
