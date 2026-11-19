-- Vínculo's first Supabase migration.
-- Verification results and moderation outcomes are server-owned; clients cannot
-- mark themselves verified or approve their own photos.

create extension if not exists pgcrypto;

do $$ begin
  create type public.verification_type as enum (
    'REAL_PERSON',
    'IDENTITY',
    'PHOTO'
  );
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.verification_status as enum (
    'NOT_STARTED',
    'PENDING',
    'VERIFIED',
    'FAILED',
    'EXPIRED',
    'MANUAL_REVIEW'
  );
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.review_status as enum (
    'PENDING',
    'APPROVED',
    'REJECTED',
    'REMOVED'
  );
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.match_status as enum (
    'ACTIVE',
    'UNMATCHED',
    'BLOCKED'
  );
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.report_status as enum (
    'OPEN',
    'IN_REVIEW',
    'RESOLVED',
    'DISMISSED'
  );
exception when duplicate_object then null;
end $$;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 40),
  date_of_birth date not null,
  gender_identity text,
  interested_in text[] not null default '{}',
  bio text not null default '' check (char_length(bio) <= 500),
  relationship_intentions text[] not null default '{}',
  occupation text,
  languages text[] not null default '{}',
  city text,
  region text,
  visibility text not null default 'ACTIVE'
    check (visibility in ('ACTIVE', 'PAUSED', 'HIDDEN')),
  onboarding_completed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.interests (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  category text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.profile_interests (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  interest_id uuid not null references public.interests(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (profile_id, interest_id)
);

create table if not exists public.user_preferences (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  age_min smallint not null default 18 check (age_min >= 18),
  age_max smallint not null default 99 check (age_max >= age_min),
  distance_km smallint not null default 50 check (distance_km between 1 and 500),
  interested_in text[] not null default '{}',
  relationship_intentions text[] not null default '{}',
  languages text[] not null default '{}',
  updated_at timestamptz not null default now()
);

create table if not exists public.profile_photos (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  object_path text not null unique,
  sort_order smallint not null default 0 check (sort_order between 0 and 19),
  moderation_status public.review_status not null default 'PENDING',
  photo_verification_status public.verification_status not null default 'NOT_STARTED',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (object_path like profile_id::text || '/%')
);

create table if not exists public.verification_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  verification_type public.verification_type not null,
  provider text not null,
  provider_session_reference text,
  status public.verification_status not null default 'PENDING',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.verification_results (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  verification_type public.verification_type not null,
  provider text not null,
  provider_reference text,
  status public.verification_status not null,
  checked_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.photo_verifications (
  id uuid primary key default gen_random_uuid(),
  photo_id uuid not null references public.profile_photos(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  provider text not null,
  status public.verification_status not null default 'PENDING',
  checked_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.likes (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references public.profiles(id) on delete cascade,
  target_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (actor_id, target_id),
  check (actor_id <> target_id)
);

create table if not exists public.passes (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references public.profiles(id) on delete cascade,
  target_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (actor_id, target_id),
  check (actor_id <> target_id)
);

create table if not exists public.matches (
  id uuid primary key default gen_random_uuid(),
  user_a uuid not null references public.profiles(id) on delete cascade,
  user_b uuid not null references public.profiles(id) on delete cascade,
  status public.match_status not null default 'ACTIVE',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (user_a < user_b),
  unique (user_a, user_b)
);

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null unique references public.matches(id) on delete cascade,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 4000),
  read_at timestamptz,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.message_attachments (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.messages(id) on delete cascade,
  object_path text not null unique,
  media_type text not null,
  moderation_status public.review_status not null default 'PENDING',
  created_at timestamptz not null default now()
);

create table if not exists public.blocks (
  id uuid primary key default gen_random_uuid(),
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  reported_user_id uuid references public.profiles(id) on delete set null,
  message_id uuid references public.messages(id) on delete set null,
  category text not null check (
    category in (
      'FAKE_PROFILE',
      'IMPERSONATION',
      'SCAM',
      'HARASSMENT',
      'INAPPROPRIATE_CONTENT',
      'THREATS',
      'UNDERAGE',
      'SPAM',
      'OTHER'
    )
  ),
  description text not null default '' check (char_length(description) <= 2000),
  status public.report_status not null default 'OPEN',
  created_at timestamptz not null default now(),
  check (reported_user_id is not null or message_id is not null)
);

create table if not exists public.moderation_cases (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null unique references public.reports(id) on delete cascade,
  assigned_admin_id uuid references auth.users(id) on delete set null,
  priority text not null default 'NORMAL'
    check (priority in ('LOW', 'NORMAL', 'HIGH', 'URGENT')),
  status public.report_status not null default 'OPEN',
  resolution text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.moderation_actions (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.moderation_cases(id) on delete cascade,
  admin_id uuid not null references auth.users(id) on delete restrict,
  action text not null,
  notes text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.trust_signals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  signal_type text not null,
  severity text not null check (severity in ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
  source text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.trust_risk_assessments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  risk_level text not null check (risk_level in ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
  explanation jsonb not null default '{}'::jsonb,
  reviewed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.notification_preferences (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  matches_enabled boolean not null default true,
  messages_enabled boolean not null default true,
  safety_enabled boolean not null default true,
  email_enabled boolean not null default false,
  message_previews_enabled boolean not null default false,
  quiet_hours_start time,
  quiet_hours_end time,
  updated_at timestamptz not null default now()
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  notification_type text not null,
  title text not null,
  body text not null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.user_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  push_token text,
  platform text not null check (platform in ('IOS', 'ANDROID', 'WEB')),
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (user_id, push_token)
);

create table if not exists public.user_privacy_settings (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  show_age boolean not null default true,
  show_distance boolean not null default false,
  show_city boolean not null default true,
  profile_visible boolean not null default true,
  read_receipts_enabled boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('SUPER_ADMIN', 'ADMIN', 'MODERATOR', 'SUPPORT')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  subject_type text not null,
  subject_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  city text,
  starts_at timestamptz not null,
  capacity integer check (capacity is null or capacity > 0),
  published boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.event_bookings (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'RESERVED'
    check (status in ('RESERVED', 'CANCELLED', 'ATTENDED')),
  created_at timestamptz not null default now(),
  unique (event_id, user_id)
);

create index if not exists profiles_visibility_idx
  on public.profiles (visibility, onboarding_completed);
create index if not exists profile_photos_owner_order_idx
  on public.profile_photos (profile_id, sort_order);
create index if not exists verification_results_user_type_idx
  on public.verification_results (user_id, verification_type, created_at desc);
create index if not exists matches_user_a_idx on public.matches (user_a, status);
create index if not exists matches_user_b_idx on public.matches (user_b, status);
create index if not exists messages_conversation_created_idx
  on public.messages (conversation_id, created_at desc);
create index if not exists reports_status_created_idx
  on public.reports (status, created_at);

create or replace function public.is_real_person_verified(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.verification_results
    where user_id = p_user_id
      and verification_type = 'REAL_PERSON'
      and status = 'VERIFIED'
  );
$$;

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  birth_date date;
  chosen_name text;
begin
  birth_date := nullif(new.raw_user_meta_data ->> 'date_of_birth', '')::date;
  chosen_name := trim(coalesce(new.raw_user_meta_data ->> 'display_name', ''));

  if birth_date is null or birth_date > (current_date - interval '18 years')::date then
    raise exception 'AGE_REQUIREMENT';
  end if;
  if char_length(chosen_name) < 1 or char_length(chosen_name) > 40 then
    raise exception 'DISPLAY_NAME_REQUIRED';
  end if;

  insert into public.profiles (id, display_name, date_of_birth)
  values (new.id, chosen_name, birth_date)
  on conflict (id) do nothing;

  insert into public.user_preferences (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  insert into public.notification_preferences (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  insert into public.user_privacy_settings (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
  after insert on auth.users
  for each row execute procedure public.handle_new_auth_user();

create or replace function public.express_interest(p_target_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  actor_id uuid := auth.uid();
  first_id uuid;
  second_id uuid;
  new_match_id uuid;
  new_conversation_id uuid;
begin
  if actor_id is null or p_target_id is null or actor_id = p_target_id then
    raise exception 'INVALID_TARGET';
  end if;
  if not exists (
    select 1 from public.profiles
    where id = p_target_id
      and visibility = 'ACTIVE'
      and onboarding_completed
      and public.is_real_person_verified(id)
  ) then
    raise exception 'INTERACTION_NOT_ALLOWED';
  end if;
  if not public.is_real_person_verified(actor_id) then
    raise exception 'INTERACTION_NOT_ALLOWED';
  end if;
  if exists (
    select 1 from public.blocks
    where (blocker_id = actor_id and blocked_id = p_target_id)
       or (blocker_id = p_target_id and blocked_id = actor_id)
  ) then
    raise exception 'INTERACTION_NOT_ALLOWED';
  end if;
  if exists (
    select 1 from public.passes
    where actor_id = p_target_id and target_id = actor_id
  ) then
    raise exception 'INTERACTION_NOT_ALLOWED';
  end if;

  insert into public.likes (actor_id, target_id)
  values (actor_id, p_target_id)
  on conflict (actor_id, target_id) do nothing;

  if not exists (
    select 1 from public.likes
    where actor_id = p_target_id and target_id = actor_id
  ) then
    return false;
  end if;

  first_id := least(actor_id, p_target_id);
  second_id := greatest(actor_id, p_target_id);
  insert into public.matches (user_a, user_b)
  values (first_id, second_id)
  on conflict (user_a, user_b) do update set status = 'ACTIVE'
  returning id into new_match_id;

  insert into public.conversations (match_id)
  values (new_match_id)
  on conflict (match_id) do update set deleted_at = null
  returning id into new_conversation_id;

  insert into public.conversation_members (conversation_id, user_id)
  values (new_conversation_id, actor_id), (new_conversation_id, p_target_id)
  on conflict do nothing;

  return true;
end;
$$;

create or replace function public.record_pass(p_target_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  actor_id uuid := auth.uid();
begin
  if actor_id is null or p_target_id is null or actor_id = p_target_id then
    raise exception 'INVALID_TARGET';
  end if;
  if not public.is_real_person_verified(actor_id) then
    raise exception 'VERIFICATION_REQUIRED';
  end if;
  insert into public.passes (actor_id, target_id)
  values (actor_id, p_target_id)
  on conflict (actor_id, target_id) do nothing;
end;
$$;

create or replace function public.discover_profiles(p_limit integer default 20)
returns table (
  profile_id uuid,
  display_name text,
  age smallint,
  city text,
  bio text,
  relationship_intentions text[],
  interest_names text[],
  photo_paths text[],
  recommendation_reason text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  viewer_id uuid := auth.uid();
begin
  if viewer_id is null or not public.is_real_person_verified(viewer_id) then
    raise exception 'VERIFICATION_REQUIRED';
  end if;

  return query
  with viewer_preferences as (
    select
      coalesce(prefs.age_min, 18) as age_min,
      coalesce(prefs.age_max, 99) as age_max,
      coalesce(prefs.interested_in, '{}'::text[]) as interested_in,
      coalesce(prefs.relationship_intentions, '{}'::text[]) as intentions
    from public.user_preferences prefs
    where prefs.user_id = viewer_id
  )
  select
    candidate.id,
    candidate.display_name,
    case when candidate_privacy.show_age
      then date_part('year', age(current_date, candidate.date_of_birth))::smallint
      else null::smallint
    end,
    case when candidate_privacy.show_city then candidate.city else null::text end,
    candidate.bio,
    candidate.relationship_intentions,
    array(
      select interest.name
      from public.profile_interests pi
      join public.interests interest on interest.id = pi.interest_id
      where pi.profile_id = candidate.id
      order by interest.name
      limit 8
    ),
    array(
      select photo.object_path
      from public.profile_photos photo
      where photo.profile_id = candidate.id
        and photo.moderation_status = 'APPROVED'
      order by photo.sort_order, photo.created_at
      limit 5
    ),
    case
      when candidate.relationship_intentions && prefs.intentions
        then 'SIMILAR_INTENTIONS'
      when exists (
        select 1
        from public.profile_interests theirs
        join public.profile_interests mine
          on mine.interest_id = theirs.interest_id
         and mine.profile_id = viewer_id
        where theirs.profile_id = candidate.id
      )
        then 'SHARED_INTERESTS'
      else 'WITHIN_YOUR_PREFERENCES'
    end
  from public.profiles candidate
  join public.user_privacy_settings candidate_privacy
    on candidate_privacy.user_id = candidate.id
  cross join viewer_preferences prefs
  where candidate.id <> viewer_id
    and candidate.visibility = 'ACTIVE'
    and candidate.onboarding_completed
    and candidate_privacy.profile_visible
    and public.is_real_person_verified(candidate.id)
    and candidate.date_of_birth between
      (current_date - prefs.age_max * interval '1 year')::date
      and (current_date - prefs.age_min * interval '1 year')::date
    and (
      cardinality(prefs.interested_in) = 0
      or candidate.gender_identity = any(prefs.interested_in)
    )
    and (
      cardinality(prefs.intentions) = 0
      or candidate.relationship_intentions && prefs.intentions
    )
    and exists (
      select 1 from public.profile_photos photo
      where photo.profile_id = candidate.id
        and photo.moderation_status = 'APPROVED'
    )
    and not exists (
      select 1 from public.likes existing_like
      where existing_like.actor_id = viewer_id
        and existing_like.target_id = candidate.id
    )
    and not exists (
      select 1 from public.passes existing_pass
      where existing_pass.actor_id = viewer_id
        and existing_pass.target_id = candidate.id
    )
    and not exists (
      select 1 from public.blocks b
      where (b.blocker_id = viewer_id and b.blocked_id = candidate.id)
         or (b.blocker_id = candidate.id and b.blocked_id = viewer_id)
    )
  order by
    case when candidate.relationship_intentions && prefs.intentions then 0 else 1 end,
    (
      select count(*)
      from public.profile_interests theirs
      join public.profile_interests mine
        on mine.interest_id = theirs.interest_id and mine.profile_id = viewer_id
      where theirs.profile_id = candidate.id
    ) desc,
    candidate.created_at desc
  limit greatest(1, least(coalesce(p_limit, 20), 30));
end;
$$;

create or replace function public.get_my_connections()
returns table (
  match_id uuid,
  conversation_id uuid,
  profile_id uuid,
  display_name text,
  age smallint,
  city text,
  bio text,
  photo_paths text[],
  connected_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  viewer_id uuid := auth.uid();
begin
  if viewer_id is null or not public.is_real_person_verified(viewer_id) then
    raise exception 'VERIFICATION_REQUIRED';
  end if;

  return query
  select
    m.id,
    c.id,
    candidate.id,
    candidate.display_name,
    case when privacy.show_age
      then date_part('year', age(current_date, candidate.date_of_birth))::smallint
      else null::smallint
    end,
    case when privacy.show_city then candidate.city else null::text end,
    candidate.bio,
    array(
      select photo.object_path
      from public.profile_photos photo
      where photo.profile_id = candidate.id
        and photo.moderation_status = 'APPROVED'
      order by photo.sort_order, photo.created_at
      limit 1
    ),
    m.created_at
  from public.matches m
  join public.conversations c on c.match_id = m.id and c.deleted_at is null
  join public.profiles candidate
    on candidate.id = case when m.user_a = viewer_id then m.user_b else m.user_a end
  join public.user_privacy_settings privacy on privacy.user_id = candidate.id
  where (m.user_a = viewer_id or m.user_b = viewer_id)
    and m.status = 'ACTIVE'
    and candidate.visibility = 'ACTIVE'
    and candidate.onboarding_completed
    and public.is_real_person_verified(candidate.id)
    and not exists (
      select 1 from public.blocks b
      where (b.blocker_id = viewer_id and b.blocked_id = candidate.id)
         or (b.blocker_id = candidate.id and b.blocked_id = viewer_id)
    )
  order by m.created_at desc;
end;
$$;

create or replace function public.get_my_conversations()
returns table (
  conversation_id uuid,
  match_id uuid,
  other_profile_id uuid,
  display_name text,
  age smallint,
  city text,
  photo_path text,
  last_message text,
  last_message_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  viewer_id uuid := auth.uid();
begin
  if viewer_id is null or not public.is_real_person_verified(viewer_id) then
    raise exception 'VERIFICATION_REQUIRED';
  end if;

  return query
  select
    c.id,
    m.id,
    candidate.id,
    candidate.display_name,
    case when privacy.show_age
      then date_part('year', age(current_date, candidate.date_of_birth))::smallint
      else null::smallint
    end,
    case when privacy.show_city then candidate.city else null::text end,
    (
      select photo.object_path
      from public.profile_photos photo
      where photo.profile_id = candidate.id
        and photo.moderation_status = 'APPROVED'
      order by photo.sort_order, photo.created_at
      limit 1
    ),
    last_message.body,
    last_message.created_at
  from public.conversations c
  join public.matches m on m.id = c.match_id
  join public.profiles candidate
    on candidate.id = case when m.user_a = viewer_id then m.user_b else m.user_a end
  join public.user_privacy_settings privacy on privacy.user_id = candidate.id
  left join lateral (
    select message.body, message.created_at
    from public.messages message
    where message.conversation_id = c.id and message.deleted_at is null
    order by message.created_at desc
    limit 1
  ) last_message on true
  where (m.user_a = viewer_id or m.user_b = viewer_id)
    and m.status = 'ACTIVE'
    and c.deleted_at is null
    and candidate.visibility = 'ACTIVE'
    and public.is_real_person_verified(candidate.id)
    and not exists (
      select 1 from public.blocks b
      where (b.blocker_id = viewer_id and b.blocked_id = candidate.id)
         or (b.blocker_id = candidate.id and b.blocked_id = viewer_id)
    )
  order by coalesce(last_message.created_at, c.created_at) desc;
end;
$$;

create or replace function public.end_match(p_match_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  viewer_id uuid := auth.uid();
begin
  if viewer_id is null then
    raise exception 'AUTH_REQUIRED';
  end if;
  update public.matches
  set status = 'UNMATCHED', updated_at = now()
  where id = p_match_id
    and status = 'ACTIVE'
    and (user_a = viewer_id or user_b = viewer_id);

  if not found then
    raise exception 'MATCH_NOT_FOUND';
  end if;

  update public.conversations
  set deleted_at = now()
  where match_id = p_match_id;
end;
$$;

create or replace function public.submit_report(
  p_reported_user_id uuid,
  p_category text,
  p_description text default ''
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  viewer_id uuid := auth.uid();
  report_id uuid;
begin
  if viewer_id is null then
    raise exception 'AUTH_REQUIRED';
  end if;
  if p_reported_user_id is null or p_reported_user_id = viewer_id then
    raise exception 'REPORT_NOT_ALLOWED';
  end if;
  if not exists (
    select 1 from public.matches m
    where (m.user_a = viewer_id and m.user_b = p_reported_user_id)
       or (m.user_b = viewer_id and m.user_a = p_reported_user_id)
  ) then
    raise exception 'REPORT_NOT_ALLOWED';
  end if;

  insert into public.reports (
    reporter_id, reported_user_id, category, description
  )
  values (
    viewer_id,
    p_reported_user_id,
    p_category,
    left(trim(coalesce(p_description, '')), 2000)
  )
  returning id into report_id;

  return report_id;
end;
$$;

create or replace function public.can_send_to_conversation(p_conversation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.conversations c
    join public.matches m on m.id = c.match_id
    join public.conversation_members cm on cm.conversation_id = c.id
    where c.id = p_conversation_id
      and cm.user_id = auth.uid()
      and m.status = 'ACTIVE'
      and public.is_real_person_verified(m.user_a)
      and public.is_real_person_verified(m.user_b)
      and not exists (
        select 1 from public.blocks b
        where (b.blocker_id = m.user_a and b.blocked_id = m.user_b)
           or (b.blocker_id = m.user_b and b.blocked_id = m.user_a)
      )
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.admin_users
    where user_id = auth.uid() and active
  );
$$;

create or replace function public.can_view_profile_media(p_object_path text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profile_photos photo
    join public.profiles profile on profile.id = photo.profile_id
    join public.user_privacy_settings privacy on privacy.user_id = profile.id
    where photo.object_path = p_object_path
      and photo.moderation_status = 'APPROVED'
      and profile.visibility = 'ACTIVE'
      and profile.onboarding_completed
      and privacy.profile_visible
      and auth.uid() <> photo.profile_id
      and public.is_real_person_verified(auth.uid())
      and public.is_real_person_verified(photo.profile_id)
      and not exists (
        select 1 from public.blocks b
        where (b.blocker_id = auth.uid() and b.blocked_id = photo.profile_id)
           or (b.blocker_id = photo.profile_id and b.blocked_id = auth.uid())
      )
  );
$$;

revoke all on function public.is_real_person_verified(uuid) from public, anon, authenticated;
revoke all on function public.handle_new_auth_user() from public, anon, authenticated;
revoke all on function public.express_interest(uuid) from public, anon;
revoke all on function public.record_pass(uuid) from public, anon;
revoke all on function public.discover_profiles(integer) from public, anon;
revoke all on function public.get_my_connections() from public, anon;
revoke all on function public.get_my_conversations() from public, anon;
revoke all on function public.end_match(uuid) from public, anon;
revoke all on function public.submit_report(uuid, text, text) from public, anon;
revoke all on function public.can_send_to_conversation(uuid) from public, anon;
revoke all on function public.is_admin() from public, anon;
revoke all on function public.can_view_profile_media(text) from public, anon;

alter table public.profiles enable row level security;
alter table public.interests enable row level security;
alter table public.profile_interests enable row level security;
alter table public.user_preferences enable row level security;
alter table public.profile_photos enable row level security;
alter table public.verification_sessions enable row level security;
alter table public.verification_results enable row level security;
alter table public.photo_verifications enable row level security;
alter table public.likes enable row level security;
alter table public.passes enable row level security;
alter table public.matches enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;
alter table public.message_attachments enable row level security;
alter table public.blocks enable row level security;
alter table public.reports enable row level security;
alter table public.moderation_cases enable row level security;
alter table public.moderation_actions enable row level security;
alter table public.trust_signals enable row level security;
alter table public.trust_risk_assessments enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.notifications enable row level security;
alter table public.user_devices enable row level security;
alter table public.user_privacy_settings enable row level security;
alter table public.admin_users enable row level security;
alter table public.audit_logs enable row level security;
alter table public.events enable row level security;
alter table public.event_bookings enable row level security;

revoke all on all tables in schema public from anon, authenticated;
grant select on public.interests to authenticated;
grant select, update (display_name, gender_identity, interested_in, bio,
  relationship_intentions, occupation, languages, city, region, visibility,
  onboarding_completed, updated_at) on public.profiles to authenticated;
grant select, insert, delete on public.profile_interests to authenticated;
grant select, insert, delete on public.profile_photos to authenticated;
grant update (sort_order, updated_at) on public.profile_photos to authenticated;
grant select, insert, update, delete on public.user_preferences to authenticated;
grant select (user_id, verification_type, status, checked_at, created_at)
  on public.verification_results to authenticated;
grant select on public.photo_verifications to authenticated;
grant select on public.likes to authenticated;
grant select on public.passes to authenticated;
grant select on public.matches to authenticated;
grant select on public.conversations to authenticated;
grant select on public.conversation_members to authenticated;
grant select, insert on public.messages to authenticated;
grant select on public.message_attachments to authenticated;
grant select, insert, delete on public.blocks to authenticated;
grant select on public.reports to authenticated;
grant select, insert, update, delete on public.notification_preferences to authenticated;
grant select, update (read_at) on public.notifications to authenticated;
grant select, insert, update, delete on public.user_devices to authenticated;
grant select, insert, update on public.user_privacy_settings to authenticated;
grant select on public.admin_users to authenticated;
grant select, insert on public.event_bookings to authenticated;
grant select on public.events to authenticated;
grant select, insert, update on public.moderation_cases to authenticated;
grant select, insert on public.moderation_actions to authenticated;
grant select on public.trust_signals to authenticated;
grant select on public.trust_risk_assessments to authenticated;
grant select on public.audit_logs to authenticated;
grant execute on function public.express_interest(uuid) to authenticated;
grant execute on function public.record_pass(uuid) to authenticated;
grant execute on function public.discover_profiles(integer) to authenticated;
grant execute on function public.get_my_connections() to authenticated;
grant execute on function public.get_my_conversations() to authenticated;
grant execute on function public.end_match(uuid) to authenticated;
grant execute on function public.submit_report(uuid, text, text) to authenticated;
grant execute on function public.can_send_to_conversation(uuid) to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.can_view_profile_media(text) to authenticated;

create policy "profiles_read_own"
  on public.profiles for select to authenticated
  using (id = auth.uid());
create policy "profiles_update_own"
  on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy "interests_read"
  on public.interests for select to authenticated using (true);
create policy "profile_interests_read_own"
  on public.profile_interests for select to authenticated
  using (profile_id = auth.uid());
create policy "profile_interests_insert_own"
  on public.profile_interests for insert to authenticated
  with check (profile_id = auth.uid());
create policy "profile_interests_delete_own"
  on public.profile_interests for delete to authenticated
  using (profile_id = auth.uid());

create policy "preferences_own"
  on public.user_preferences for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "photos_read_own"
  on public.profile_photos for select to authenticated
  using (profile_id = auth.uid());
create policy "photos_insert_own"
  on public.profile_photos for insert to authenticated
  with check (profile_id = auth.uid());
create policy "photos_update_own"
  on public.profile_photos for update to authenticated
  using (profile_id = auth.uid()) with check (profile_id = auth.uid());
create policy "photos_delete_own"
  on public.profile_photos for delete to authenticated
  using (profile_id = auth.uid());

create policy "verification_results_read_own"
  on public.verification_results for select to authenticated
  using (user_id = auth.uid());
create policy "photo_verifications_read_own"
  on public.photo_verifications for select to authenticated
  using (user_id = auth.uid());

create policy "likes_read_involved"
  on public.likes for select to authenticated
  using (actor_id = auth.uid() or target_id = auth.uid());
create policy "passes_read_own"
  on public.passes for select to authenticated
  using (actor_id = auth.uid());
create policy "matches_read_participant"
  on public.matches for select to authenticated
  using (user_a = auth.uid() or user_b = auth.uid());
create policy "conversations_read_member"
  on public.conversations for select to authenticated
  using (
    exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id = id and cm.user_id = auth.uid()
    )
  );
create policy "conversation_members_read_self"
  on public.conversation_members for select to authenticated
  using (user_id = auth.uid());
create policy "messages_read_member"
  on public.messages for select to authenticated
  using (
    exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id = messages.conversation_id
        and cm.user_id = auth.uid()
    )
  );
create policy "messages_insert_verified_member"
  on public.messages for insert to authenticated
  with check (
    sender_id = auth.uid()
    and public.can_send_to_conversation(messages.conversation_id)
  );
create policy "attachments_read_member"
  on public.message_attachments for select to authenticated
  using (
    exists (
      select 1 from public.messages msg
      join public.conversation_members cm
        on cm.conversation_id = msg.conversation_id
      where msg.id = message_id and cm.user_id = auth.uid()
    )
  );

create policy "blocks_read_involved"
  on public.blocks for select to authenticated
  using (blocker_id = auth.uid() or blocked_id = auth.uid());
create policy "blocks_insert_own"
  on public.blocks for insert to authenticated
  with check (blocker_id = auth.uid());
create policy "blocks_delete_own"
  on public.blocks for delete to authenticated
  using (blocker_id = auth.uid());
create policy "reports_read_reporter"
  on public.reports for select to authenticated
  using (reporter_id = auth.uid() or public.is_admin());
create policy "moderation_cases_admin"
  on public.moderation_cases for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy "moderation_actions_admin"
  on public.moderation_actions for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy "trust_signals_admin"
  on public.trust_signals for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy "risk_assessments_admin"
  on public.trust_risk_assessments for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy "admin_users_read_self_or_admin"
  on public.admin_users for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
create policy "audit_logs_admin_read"
  on public.audit_logs for select to authenticated
  using (public.is_admin());

create policy "notification_preferences_own"
  on public.notification_preferences for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "notifications_read_own"
  on public.notifications for select to authenticated
  using (user_id = auth.uid());
create policy "notifications_update_own"
  on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "devices_own"
  on public.user_devices for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "privacy_own"
  on public.user_privacy_settings for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "events_read_published"
  on public.events for select to authenticated using (published);
create policy "event_bookings_own"
  on public.event_bookings for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

insert into storage.buckets (id, name, public)
values ('profile-media', 'profile-media', false)
on conflict (id) do nothing;

drop policy if exists "profile_media_upload_own" on storage.objects;
create policy "profile_media_upload_own"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'profile-media'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "profile_media_read_own" on storage.objects;
create policy "profile_media_read_own"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'profile-media'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.can_view_profile_media(name)
    )
  );

drop policy if exists "profile_media_delete_own" on storage.objects;
create policy "profile_media_delete_own"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'profile-media'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'messages'
    ) then
    alter publication supabase_realtime add table public.messages;
  end if;
end $$;

-- Keep sensitive provider session references and internal assessments private.
revoke all on public.verification_sessions from anon, authenticated;
revoke all on public.moderation_cases from anon, authenticated;
revoke all on public.moderation_actions from anon, authenticated;
revoke all on public.trust_signals from anon, authenticated;
revoke all on public.trust_risk_assessments from anon, authenticated;
revoke all on public.audit_logs from anon, authenticated;

-- Profiles and verification remain private until a reviewed public-profile RPC
-- and a real verification provider are connected in the next implementation phase.
