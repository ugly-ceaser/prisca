-- Sign movements recorded by volunteers to train and test recognition.
-- Holds body and hand points only: no video, audio, names or email addresses.
create table public.recordings (
  id              bigint generated always as identity primary key,
  contributor_id  uuid not null,      -- random id made on the contributor's device
  sign            text not null check (length(sign) between 1 and 40),
  consent_version text not null,
  aspect          real not null check (aspect > 0),
  frames          jsonb not null check (jsonb_typeof(frames) = 'array'),
  created_at      timestamptz not null default now()
);

create index recordings_contributor_idx on public.recordings (contributor_id);
create index recordings_sign_idx on public.recordings (sign);

-- No policies and no grants for anon or authenticated: only our server code,
-- signed with its AWS role, can read or write recordings.
alter table public.recordings enable row level security;
grant select, insert, delete on public.recordings to service_role;
