-- =====================================================================
-- FAT CAT: database setup for Supabase
-- Paste this whole file into Supabase > SQL Editor > New query > Run.
-- It is safe to run again: it only creates what does not exist yet.
-- =====================================================================

-- ---------- Tables ----------------------------------------------------

-- Public info about each player: everyone signed in can see this.
create table if not exists public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  username   text not null unique check (username ~ '^[a-z0-9_]{3,20}$'),
  cat_name   text not null default 'Mochi' check (char_length(cat_name) between 1 and 20),
  fur        text not null default 'orange'
             check (fur in ('orange', 'gray', 'black', 'white', 'cream', 'pink')),
  created_at timestamptz not null default now()
);

-- Private goal: only the owner can see it.
create table if not exists public.goals (
  user_id uuid primary key references auth.users (id) on delete cascade,
  target  int  not null default 2000 check (target between 800 and 6000)
);

-- Food and exercise log: only the owner can see or change it.
create table if not exists public.entries (
  id         bigint generated always as identity primary key,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind       text not null check (kind in ('food', 'exercise')),
  name       text not null check (char_length(name) between 1 and 120),
  emoji      text not null default '',
  calories   int  not null check (calories between 0 and 20000),
  day        date not null,
  created_at timestamptz not null default now()
);
create index if not exists entries_user_day on public.entries (user_id, day);
-- an emoji is a few characters at most; stop anyone stuffing huge text in there
alter table public.entries drop constraint if exists entries_emoji_short;
alter table public.entries add constraint entries_emoji_short check (char_length(emoji) <= 16) not valid;

-- Who you added as a friend (one-way, like following).
create table if not exists public.friends (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  friend_id  uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, friend_id),
  check (user_id <> friend_id)
);

-- ---------- Row level security (who can read / write what) -----------

alter table public.profiles enable row level security;
alter table public.goals    enable row level security;
alter table public.entries  enable row level security;
alter table public.friends  enable row level security;

drop policy if exists "profiles: signed-in users can read" on public.profiles;
create policy "profiles: signed-in users can read" on public.profiles
  for select to authenticated using (true);
drop policy if exists "profiles: owner can update" on public.profiles;
create policy "profiles: owner can update" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "goals: owner only" on public.goals;
create policy "goals: owner only" on public.goals
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "entries: owner only" on public.entries;
create policy "entries: owner only" on public.entries
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "friends: owner only" on public.friends;
create policy "friends: owner only" on public.friends
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Signed-in users may use the tables (the policies above still decide WHICH rows).
-- Logged-out visitors get nothing.
grant usage on schema public to authenticated;
grant select on public.profiles to authenticated;
grant select, insert, update, delete on public.goals, public.entries, public.friends to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- Usernames can't be changed after sign-up (the login depends on them).
revoke update on public.profiles from authenticated;
grant update (cat_name, fur) on public.profiles to authenticated;

-- ---------- New sign-ups get a profile + goal automatically ----------

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, username, cat_name, fur)
  values (
    new.id,
    -- the username is the part of the login before the @, so the name people
    -- see always matches the account that logs in with it
    lower(split_part(new.email, '@', 1)),
    coalesce(nullif(new.raw_user_meta_data ->> 'cat_name', ''), 'Mochi'),
    coalesce(nullif(new.raw_user_meta_data ->> 'fur', ''), 'orange')
  );
  insert into public.goals (user_id, target)
  values (new.id, coalesce((new.raw_user_meta_data ->> 'target')::int, 2000));
  -- everyone starts with @chonky (Lord Chonkington) as their first friend
  insert into public.friends (user_id, friend_id)
  select new.id, c.id from public.profiles c
  where c.username = 'chonky' and c.id <> new.id
  on conflict do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Give people who signed up before @chonky existed him as a friend too.
insert into public.friends (user_id, friend_id)
select p.id, c.id
from public.profiles p
join public.profiles c on c.username = 'chonky'
where p.id <> c.id
on conflict do nothing;

-- ---------- Cat shapes, without revealing anyone's log ---------------
-- Returns only each cat's size. Rule: average net calories (food - exercise)
-- over the days in the last 7 where food was logged, as % of the target.
--   < 75% skinny | 75-100% fit | 100-110% normal | 110-125% fat | > 125% chonky
--   no food logged in the last 7 days -> normal
-- Today only counts once you've reached 75% of your target, so a light
-- breakfast doesn't make your cat skinny, but overeating shows right away.

create or replace function public.cat_shapes(ids uuid[], today date)
returns table (id uuid, username text, cat_name text, fur text, stage text)
language sql stable security definer set search_path = public as $$
  with daily as (
    select e.user_id, e.day,
           sum(case when e.kind = 'food' then e.calories else -e.calories end) as net
    from public.entries e
    where e.user_id = any(ids)
      and e.day between today - 6 and today
    group by e.user_id, e.day
    having count(*) filter (where e.kind = 'food') > 0
  ),
  avgs as (
    select d.user_id, avg(d.net) as avg_net
    from daily d
    left join public.goals g on g.user_id = d.user_id
    where d.day < today or d.net >= 0.75 * coalesce(g.target, 2000)
    group by d.user_id
  )
  select p.id, p.username, p.cat_name, p.fur,
         case
           when a.avg_net is null then 'normal'
           when a.avg_net < 0.75 * coalesce(g.target, 2000) then 'skinny'
           when a.avg_net <= 1.00 * coalesce(g.target, 2000) then 'fit'
           when a.avg_net <= 1.10 * coalesce(g.target, 2000) then 'normal'
           when a.avg_net <= 1.25 * coalesce(g.target, 2000) then 'fat'
           else 'chonky'
         end as stage
  from public.profiles p
  left join avgs a on a.user_id = p.id
  left join public.goals g on g.user_id = p.id
  where p.id = any(ids);
$$;

revoke all on function public.cat_shapes(uuid[], date) from public, anon;
grant execute on function public.cat_shapes(uuid[], date) to authenticated;
