-- Additive rollout: no existing auth user, identity, or leaderboard is modified.
begin;
create table public.player_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_]{3,20}$'),
  avatar text not null default 'ball' check (avatar in ('ball','glove','boot','star')),
  favorite_club text check (favorite_club in ('crimson','azure','blanco','noir','verde','golden','viola','coral')),
  total_matches integer not null default 0,
  wins integer not null default 0,
  losses integer not null default 0,
  goals integer not null default 0,
  trophies integer not null default 0,
  career_progress jsonb not null default '{}'::jsonb,
  achievements text[] not null default '{}'
);
create table public.player_sessions (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  player_id uuid not null references public.player_profiles(id) on delete cascade,
  expires_at timestamptz not null
);
create index player_sessions_expiry on public.player_sessions (expires_at);
create table public.player_auth_limits (
  bucket text primary key,
  attempts integer not null,
  expires_at timestamptz not null
);
create index player_auth_limits_expiry on public.player_auth_limits (expires_at);
create table public.player_progress_events (
  player_id uuid not null references public.player_profiles(id) on delete cascade,
  event_id uuid not null,
  kind text not null check (kind in ('match','trophy')),
  scored integer not null check (scored between 0 and 99),
  conceded integer not null check (conceded between 0 and 99),
  primary key (player_id, event_id)
);

-- Browser has no database token. Only the trusted gateway may access these
-- tables, using the identity from its validated session, never from a request body.
alter table public.player_profiles enable row level security;
alter table public.player_sessions enable row level security;
alter table public.player_auth_limits enable row level security;
alter table public.player_progress_events enable row level security;
revoke all on public.player_profiles, public.player_sessions, public.player_auth_limits, public.player_progress_events from public, anon, authenticated;
grant select, insert, update, delete on public.player_profiles, public.player_sessions, public.player_auth_limits, public.player_progress_events to service_role;

-- Admin-only metadata marks gateway signups. Public user metadata is ignored.
-- The unique constraint is part of the auth.users insert transaction.
create function public.create_goal_rush_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.raw_app_meta_data ->> 'goal_rush_username' is not null then
    insert into public.player_profiles (id, username)
    values (new.id, new.raw_app_meta_data ->> 'goal_rush_username');
  end if;
  return new;
end;
$$;
revoke all on function public.create_goal_rush_profile() from public, anon, authenticated;
create trigger goal_rush_create_profile after insert on auth.users
for each row execute function public.create_goal_rush_profile();

create function public.consume_player_auth_attempt(p_bucket text, p_max integer) returns boolean
language plpgsql security invoker set search_path = '' as $$
declare n integer;
begin
  insert into public.player_auth_limits as limits (bucket, attempts, expires_at)
  values (p_bucket, 1, now() + interval '15 minutes')
  on conflict (bucket) do update set
    attempts = case when limits.expires_at <= now() then 1 else least(limits.attempts + 1, p_max + 1) end,
    expires_at = case when limits.expires_at <= now() then excluded.expires_at else limits.expires_at end
  returning attempts into n;
  return n <= p_max;
end;
$$;
revoke all on function public.consume_player_auth_attempt(text, integer) from public, anon, authenticated;
grant execute on function public.consume_player_auth_attempt(text, integer) to service_role;

create function public.record_player_progress(p_player uuid, p_event uuid, p_kind text, p_scored integer, p_conceded integer) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  insert into public.player_progress_events (player_id, event_id, kind, scored, conceded)
  values (p_player, p_event, p_kind, p_scored, p_conceded)
  on conflict do nothing;
  if not found then return; end if;
  update public.player_profiles set
    total_matches = total_matches + (p_kind = 'match')::int,
    wins = wins + (p_kind = 'match' and p_scored > p_conceded)::int,
    losses = losses + (p_kind = 'match' and p_scored < p_conceded)::int,
    goals = goals + case when p_kind = 'match' then p_scored else 0 end,
    trophies = trophies + (p_kind = 'trophy')::int,
    achievements = array(select distinct badge from unnest(
      achievements ||
      case when p_kind = 'match' and p_scored > p_conceded then array['first-win'] else array[]::text[] end ||
      case when p_kind = 'trophy' then array['cup-winner'] else array[]::text[] end
    ) as badges(badge) order by badge)
  where id = p_player;
end;
$$;
revoke all on function public.record_player_progress(uuid, uuid, text, integer, integer) from public, anon, authenticated;
grant execute on function public.record_player_progress(uuid, uuid, text, integer, integer) to service_role;
commit;
