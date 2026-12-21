-- Member profiles, account lifecycle, admins and the audit trail (ARD-001).
-- Every table here is reached only by our server code, signed with its AWS role:
-- no grants or policies for anon or authenticated, so a valid sign-in token
-- can't skip the suspension and deletion checks by calling the Data API.

create table public.profiles (
  user_id               text primary key references auth."user"(id) on delete cascade,
  display_name          text check (length(display_name) between 1 and 48),
  photo_object_key      text,
  pronouns              text check (length(pronouns) between 1 and 40),
  preferred_language    text check (preferred_language ~ '^[a-z]{2,3}(-[A-Z]{2})?$'),
  city                  text check (length(city) between 1 and 80),
  region                text check (length(region) between 1 and 80),
  country_code          text check (country_code ~ '^[A-Z]{2}$'),
  -- Kept apart because a deletion request stays scheduled during a suspension.
  suspended_at          timestamptz,
  deletion_requested_at timestamptz,
  purge_after           timestamptz,
  lifecycle_state       text not null generated always as (
    case
      when suspended_at is not null then 'suspended'
      when deletion_requested_at is not null then 'pending_deletion'
      else 'active'
    end
  ) stored,
  purge_claimed_at      timestamptz,
  purge_attempts        integer not null default 0,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  check ((deletion_requested_at is null) = (purge_after is null))
);
create index profiles_purge_idx on public.profiles (purge_after) where purge_after is not null;

-- Rows are added only by direct database access: no endpoint can create an admin.
create table public.admins (
  user_id    text primary key references auth."user"(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- No foreign key: events outlive the account. Holds ids and codes only.
create table public.account_audit_events (
  id          bigint generated always as identity primary key,
  user_id     text not null,
  event       text not null check (event in (
    'deletion_requested', 'deletion_cancelled', 'suspended', 'reinstated', 'purge_failed', 'purged')),
  source      text not null check (source in ('member', 'admin', 'automated', 'system')),
  actor_id    text,
  reason_code text check (reason_code ~ '^[a-z][a-z0-9_]{1,39}$'),
  outcome     text not null default 'succeeded' check (outcome in ('succeeded', 'failed')),
  created_at  timestamptz not null default now(),
  check (source <> 'admin' or actor_id is not null)
);
create index account_audit_events_user_idx on public.account_audit_events (user_id, created_at);

-- Photo objects to delete. A key is listed before its upload starts and leaves
-- once a profile points to it, so a crash at any step can't strand a photo.
create table public.photo_deletions (
  object_key text primary key,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.admins enable row level security;
alter table public.account_audit_events enable row level security;
alter table public.photo_deletions enable row level security;
grant select, insert, update on public.profiles to service_role;
grant select on public.admins to service_role;
grant select, insert on public.account_audit_events to service_role;
grant select, insert, delete on public.photo_deletions to service_role;

-- Point the profile at an uploaded photo (or none) and queue the old one for deletion.
create function public.set_profile_photo(p_user_id text, p_object_key text)
returns table (updated boolean, old_object_key text)
language plpgsql set search_path = '' as $$
declare
  v_old text;
begin
  select p.photo_object_key into v_old from public.profiles p
    where p.user_id = p_user_id and p.lifecycle_state = 'active' for update;
  if not found then
    return query select false, null::text;
    return;
  end if;
  if p_object_key is not null then
    delete from public.photo_deletions d where d.object_key = p_object_key;
    if not found then  -- already swept: the object is gone
      return query select false, null::text;
      return;
    end if;
  end if;
  if v_old is not null then
    insert into public.photo_deletions (object_key) values (v_old) on conflict do nothing;
  end if;
  update public.profiles p set photo_object_key = p_object_key, updated_at = now() where p.user_id = p_user_id;
  return query select true, v_old;
end $$;

-- The four transitions return the state afterwards, or no row if there is no such
-- member. Repeating one changes nothing and adds no second audit event.
create function public.request_account_deletion(p_user_id text)
returns table (state text, purge_at timestamptz)
language plpgsql set search_path = '' as $$
begin
  update public.profiles p
    set deletion_requested_at = now(), purge_after = now() + interval '30 days', updated_at = now()
    where p.user_id = p_user_id and p.lifecycle_state = 'active';
  if found then
    insert into public.account_audit_events (user_id, event, source, actor_id)
      values (p_user_id, 'deletion_requested', 'member', p_user_id);
  end if;
  return query select p.lifecycle_state, p.purge_after from public.profiles p where p.user_id = p_user_id;
end $$;

create function public.cancel_account_deletion(p_user_id text)
returns table (state text, purge_at timestamptz)
language plpgsql set search_path = '' as $$
begin
  update public.profiles p
    set deletion_requested_at = null, purge_after = null, purge_claimed_at = null, purge_attempts = 0,
        updated_at = now()
    where p.user_id = p_user_id and p.lifecycle_state = 'pending_deletion' and p.purge_after > now();
  if found then
    insert into public.account_audit_events (user_id, event, source, actor_id)
      values (p_user_id, 'deletion_cancelled', 'member', p_user_id);
  end if;
  return query select p.lifecycle_state, p.purge_after from public.profiles p where p.user_id = p_user_id;
end $$;

create function public.suspend_member(p_user_id text, p_source text, p_actor_id text, p_reason_code text)
returns table (state text, purge_at timestamptz)
language plpgsql set search_path = '' as $$
begin
  -- A member who never opened their profile has no row yet.
  begin
    insert into public.profiles (user_id) values (p_user_id) on conflict do nothing;
  exception when foreign_key_violation then
    return;  -- no such member
  end;
  update public.profiles p set suspended_at = now(), updated_at = now()
    where p.user_id = p_user_id and p.suspended_at is null;
  if found then
    insert into public.account_audit_events (user_id, event, source, actor_id, reason_code)
      values (p_user_id, 'suspended', p_source, p_actor_id, p_reason_code);
  end if;
  return query select p.lifecycle_state, p.purge_after from public.profiles p where p.user_id = p_user_id;
end $$;

create function public.reinstate_member(p_user_id text, p_source text, p_actor_id text, p_reason_code text)
returns table (state text, purge_at timestamptz)
language plpgsql set search_path = '' as $$
begin
  update public.profiles p set suspended_at = null, updated_at = now()
    where p.user_id = p_user_id and p.suspended_at is not null;
  if found then
    insert into public.account_audit_events (user_id, event, source, actor_id, reason_code)
      values (p_user_id, 'reinstated', p_source, p_actor_id, p_reason_code);
  end if;
  return query select p.lifecycle_state, p.purge_after from public.profiles p where p.user_id = p_user_id;
end $$;

-- Take one due account, so overlapping runs never work on the same one. A claim
-- left behind by a crashed run expires after 15 minutes.
create function public.claim_due_purge()
returns table (user_id text, attempts integer)
language sql set search_path = '' as $$
  update public.profiles p set purge_claimed_at = now(), purge_attempts = p.purge_attempts + 1
  where p.user_id = (
    select d.user_id from public.profiles d
    where d.purge_after <= now()
      and (d.purge_claimed_at is null or d.purge_claimed_at < now() - interval '15 minutes')
    order by d.purge_attempts, d.purge_after
    limit 1 for update skip locked
  )
  returning p.user_id, p.purge_attempts
$$;

-- The claim stays, so a failing account waits 15 minutes and can't hold up the others.
create function public.record_purge_failure(p_user_id text, p_reason_code text)
returns void language sql set search_path = '' as $$
  insert into public.account_audit_events (user_id, event, source, reason_code, outcome)
    values (p_user_id, 'purge_failed', 'system', p_reason_code, 'failed')
$$;

-- Deleting the sign-in account cascades to the profile. Recording it in the same
-- transaction means no account can disappear without an event.
create schema if not exists private;
create function private.audit_profile_purge() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.account_audit_events (user_id, event, source) values (old.user_id, 'purged', 'system');
  return old;
end $$;
create trigger profiles_audit_purge after delete on public.profiles
  for each row execute function private.audit_profile_purge();

revoke execute on function
  public.set_profile_photo(text, text), public.request_account_deletion(text),
  public.cancel_account_deletion(text), public.suspend_member(text, text, text, text),
  public.reinstate_member(text, text, text, text), public.claim_due_purge(),
  public.record_purge_failure(text, text), private.audit_profile_purge()
  from public, anon, authenticated;
grant execute on function
  public.set_profile_photo(text, text), public.request_account_deletion(text),
  public.cancel_account_deletion(text), public.suspend_member(text, text, text, text),
  public.reinstate_member(text, text, text, text), public.claim_due_purge(),
  public.record_purge_failure(text, text)
  to service_role;
