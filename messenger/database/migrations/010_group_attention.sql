alter table chat_state add column attention_upto integer not null default 0;

insert into chat_state(user_id,peer_id,attention_upto)
    select r.user_id,r.peer_id,r.last_id
    from reads r join chat_groups g on g.id=-r.peer_id
    where r.peer_id<0 and g.kind='group'
    on conflict(user_id,peer_id) do update set attention_upto=excluded.attention_upto;
