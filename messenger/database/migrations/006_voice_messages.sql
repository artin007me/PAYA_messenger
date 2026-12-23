alter table media add column duration_ms integer not null default 0;
alter table media add column waveform text not null default '[]';
alter table messages add column client_key text;
create unique index messages_client_key on messages(sender_id,client_key) where client_key is not null;
