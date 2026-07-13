-- Fantasy League schema
-- Run this once in the Supabase SQL editor (Project > SQL Editor > New query).
-- Safe to re-run in full any time — every statement is idempotent.

create extension if not exists "pgcrypto";

-- ---------- Tables ----------

create table if not exists players (
  id integer primary key,                 -- FPL element id, so it matches season to season
  name text not null,
  team text not null,
  position text not null check (position in ('GKP','DEF','MID','FWD')),
  price numeric not null default 0,       -- live FPL price
  price_locked numeric,                   -- set once via "Lock prices"; budgets use this
  minutes integer default 0,
  goals_season integer default 0,
  clean_sheets_season integer default 0,
  updated_at timestamptz default now()
);

create table if not exists managers (
  id uuid primary key default gen_random_uuid(),
  manager_name text not null,
  team_name text not null,
  paid boolean not null default false,
  created_at timestamptz default now()
);

-- Edit tokens live in a separate table with NO public read policy at all —
-- unlike every other table here, this one is locked to the service role
-- only. Putting it on managers directly would leak every token to anyone
-- with the public anon key, since managers is (intentionally) publicly
-- readable for the shareable league link.
create table if not exists manager_secrets (
  manager_id uuid primary key references managers(id) on delete cascade,
  edit_token uuid not null default gen_random_uuid()
);
alter table manager_secrets enable row level security;
-- deliberately no policies — RLS with zero policies means anon/authenticated
-- get zero rows; only the service role (used by Netlify functions) bypasses RLS.

create or replace function create_manager_secret() returns trigger as $$
begin
  insert into manager_secrets (manager_id) values (new.id) on conflict do nothing;
  return new;
end;
$$ language plpgsql security definer;

drop trigger if exists trg_create_manager_secret on managers;
create trigger trg_create_manager_secret after insert on managers
  for each row execute function create_manager_secret();

-- Backfill: any manager that predates this trigger (or the table itself)
-- gets a secret row too.
insert into manager_secrets (manager_id)
select id from managers where id not in (select manager_id from manager_secrets);

create table if not exists squads (
  manager_id uuid not null references managers(id) on delete cascade,
  player_id integer not null references players(id) on delete cascade,
  primary key (manager_id, player_id)
);

create table if not exists scoring_rules (
  id integer primary key default 1,
  pts_gkp numeric not null default 10,
  pts_def numeric not null default 7,
  pts_mid numeric not null default 5,
  pts_fwd numeric not null default 3,
  brace_bonus numeric not null default 5,
  hattrick_bonus numeric not null default 10,
  cs_gkp numeric not null default 5,
  cs_def numeric not null default 2,
  budget_cap numeric not null default 75,
  gw_start integer not null default 1,
  gw_end integer not null default 38,
  constraint single_row check (id = 1)
);
insert into scoring_rules (id) values (1) on conflict (id) do nothing;

create table if not exists gw_archive (
  id bigserial primary key,
  gw integer not null,
  player_id integer not null references players(id) on delete cascade,
  name text not null,
  team text not null,
  position text not null,
  minutes integer not null default 0,
  goals integer not null default 0,
  clean_sheet boolean not null default false,
  points numeric not null default 0,
  archived_at timestamptz default now(),
  unique (gw, player_id)
);

create table if not exists app_settings (
  id integer primary key default 1,
  current_gw integer,
  entries_open boolean not null default true,  -- turn off once the season starts to lock team entry
  entries_deadline timestamptz,                -- optional hard cutoff; enforced server-side regardless of entries_open
  constraint single_row check (id = 1)
);
insert into app_settings (id, current_gw, entries_open, entries_deadline) values (1, null, true, null)
  on conflict (id) do nothing;
alter table app_settings add column if not exists entries_open boolean not null default true;
alter table app_settings add column if not exists entries_deadline timestamptz;

-- Rate limiting for the admin login. Locks an IP out for a set window after
-- too many wrong attempts; the lock expires on its own once locked_until
-- passes, so nobody ever needs to clear this table by hand. No public
-- policies (same pattern as manager_secrets) — only the admin-login
-- function, using the service role, can read or write this.
create table if not exists admin_login_attempts (
  ip text primary key,
  fail_count integer not null default 0,
  locked_until timestamptz,
  updated_at timestamptz default now()
);
alter table admin_login_attempts enable row level security;
-- deliberately no policies — locked to the service role only, same as manager_secrets.

-- ---------- Row Level Security ----------
-- Everything below is publicly readable (it's a shareable league-viewing
-- link). Writes only happen through the admin-gated Netlify functions,
-- which use the service role key and bypass RLS entirely — so no public
-- write policies exist at all. manager_secrets and admin_login_attempts are the
-- two exceptions and deliberately have zero read/write policies.

alter table players enable row level security;
alter table managers enable row level security;
alter table squads enable row level security;
alter table scoring_rules enable row level security;
alter table gw_archive enable row level security;
alter table app_settings enable row level security;

drop policy if exists "public read players" on players;
drop policy if exists "public read managers" on managers;
drop policy if exists "public read squads" on squads;
drop policy if exists "public read scoring_rules" on scoring_rules;
drop policy if exists "public read gw_archive" on gw_archive;
drop policy if exists "public read app_settings" on app_settings;

create policy "public read players" on players for select using (true);
create policy "public read managers" on managers for select using (true);
create policy "public read squads" on squads for select using (true);
create policy "public read scoring_rules" on scoring_rules for select using (true);
create policy "public read gw_archive" on gw_archive for select using (true);
create policy "public read app_settings" on app_settings for select using (true);

-- ---------- Views ----------

-- Per-player points, aggregated from gw_archive within the active
-- gw_start/gw_end scoring window.
create or replace view player_points as
select
  p.id as player_id,
  p.name,
  p.team,
  p.position,
  p.price,
  p.price_locked,
  coalesce((
    select sum(ga.points) from gw_archive ga, scoring_rules r
    where ga.player_id = p.id and r.id = 1 and ga.gw between r.gw_start and r.gw_end
  ), 0) as season_points,
  coalesce((
    select ga.points from gw_archive ga, app_settings s
    where ga.player_id = p.id and s.id = 1 and ga.gw = s.current_gw
  ), 0) as gw_points
from players p;

-- League standings: one row per manager with GW points (current gameweek),
-- best single gameweek, and season total — all windowed by scoring_rules.
create or replace view league_standings as
with squad_gw_points as (
  select s.manager_id, ga.gw, sum(ga.points) as gw_total
  from squads s
  join gw_archive ga on ga.player_id = s.player_id
  cross join scoring_rules r
  where r.id = 1 and ga.gw between r.gw_start and r.gw_end
  group by s.manager_id, ga.gw
)
select
  m.id as manager_id,
  m.manager_name,
  m.team_name,
  m.paid,
  coalesce((
    select sgp.gw_total from squad_gw_points sgp, app_settings st
    where sgp.manager_id = m.id and st.id = 1 and sgp.gw = st.current_gw
  ), 0) as gw_points,
  coalesce((select max(sgp.gw_total) from squad_gw_points sgp where sgp.manager_id = m.id), 0) as best_gw,
  coalesce((select sum(sgp.gw_total) from squad_gw_points sgp where sgp.manager_id = m.id), 0) as season_points
from managers m;

-- ---------- Migration notes ----------
-- If you're re-running this on a project that had the old edit_token column
-- directly on managers (before it was split into manager_secrets), run this
-- once first to migrate the data across before the column would otherwise
-- just be ignored:
--
-- insert into manager_secrets (manager_id, edit_token)
--   select id, edit_token from managers on conflict (manager_id) do nothing;
-- alter table managers drop column edit_token;
--
-- If you had the earlier version of this schema that created a table
-- called "login_attempts" (renamed to admin_login_attempts to match what
-- the code actually queries), this is safe to run and just removes the
-- unused leftover:
-- drop table if exists login_attempts;
