-- twoOfUs: private pair data and PIN-to-Supabase-Auth exchange.
-- The only PIN hashes belong in app_private.pin_credentials; never add PINs to client code.

create extension if not exists pgcrypto with schema extensions;
create schema if not exists app_private;

create table if not exists app_private.pair_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  player text not null unique check (player in ('him', 'her'))
);

create table if not exists app_private.pin_credentials (
  player text primary key check (player in ('him', 'her')),
  pin_hash text not null,
  changed_at timestamptz not null default now()
);

create table if not exists app_private.pin_attempts (
  attempt_key text primary key,
  window_started_at timestamptz not null default now(),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  locked_until timestamptz
);

revoke all on schema app_private from public, anon, authenticated;
grant usage on schema app_private to service_role;
revoke all on all tables in schema app_private from public, anon, authenticated;
grant all on all tables in schema app_private to service_role;

create or replace function public.is_pair_member()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from app_private.pair_members m where m.user_id = (select auth.uid())
  );
$$;
revoke all on function public.is_pair_member() from public, anon;
grant execute on function public.is_pair_member() to authenticated;

create or replace function public.get_my_player()
returns text
language plpgsql stable security definer
set search_path = ''
as $$
declare v_player text;
begin
  select m.player into v_player
  from app_private.pair_members m
  where m.user_id = (select auth.uid());
  if v_player is null then raise exception 'Pair access required'; end if;
  return v_player;
end;
$$;
revoke all on function public.get_my_player() from public, anon;
grant execute on function public.get_my_player() to authenticated;

-- Used only by the PIN Edge Function to catch incorrect server-side account mapping.
create or replace function public.get_pair_member_role(p_user_id uuid)
returns text
language sql stable security definer
set search_path = ''
as $$
  select m.player from app_private.pair_members m where m.user_id = p_user_id;
$$;
revoke all on function public.get_pair_member_role(uuid) from public, anon, authenticated;
grant execute on function public.get_pair_member_role(uuid) to service_role;

-- Called only by verify-pin with the service-role key. A 15 minute window
-- allows five guesses per salted client address hash.
create or replace function app_private.verify_pair_pin(p_pin text, p_attempt_key text)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  v_attempt app_private.pin_attempts%rowtype;
  v_player text;
  v_match_count integer;
begin
  if p_pin is null or p_pin !~ '^[0-9]{4,6}$' or p_attempt_key is null or length(p_attempt_key) > 128 then
    return null;
  end if;

  if random() < 0.01 then
    delete from app_private.pin_attempts a
    where a.window_started_at < now() - interval '1 day'
      and (a.locked_until is null or a.locked_until < now());
  end if;

  insert into app_private.pin_attempts (attempt_key) values (p_attempt_key)
  on conflict (attempt_key) do nothing;
  select * into v_attempt from app_private.pin_attempts a
  where a.attempt_key = p_attempt_key for update;

  if v_attempt.window_started_at < now() - interval '15 minutes' then
    update app_private.pin_attempts
      set window_started_at = now(), attempt_count = 0, locked_until = null
      where attempt_key = p_attempt_key;
    v_attempt.attempt_count := 0;
    v_attempt.locked_until := null;
  end if;
  if v_attempt.locked_until is not null and v_attempt.locked_until > now() then return null; end if;

  select count(*), min(c.player) into v_match_count, v_player from app_private.pin_credentials c
  where extensions.crypt(p_pin, c.pin_hash) = c.pin_hash;

  if v_match_count <> 1 then
    v_player := null;
  end if;
  if v_player is null then
    update app_private.pin_attempts
      set attempt_count = attempt_count + 1,
          locked_until = case when attempt_count + 1 >= 5 then now() + interval '15 minutes' else null end
      where attempt_key = p_attempt_key;
    return null;
  end if;

  update app_private.pin_attempts set attempt_count = 0, locked_until = null
  where attempt_key = p_attempt_key;
  return v_player;
end;
$$;
revoke all on function app_private.verify_pair_pin(text, text) from public, anon, authenticated;
grant execute on function app_private.verify_pair_pin(text, text) to service_role;

-- Public-schema shim so PostgREST can route the RPC; only service_role may execute it.
create or replace function public.verify_pair_pin(p_pin text, p_attempt_key text)
returns text
language sql security definer
set search_path = ''
as $$ select app_private.verify_pair_pin(p_pin, p_attempt_key); $$;
revoke all on function public.verify_pair_pin(text, text) from public, anon, authenticated;
grant execute on function public.verify_pair_pin(text, text) to service_role;

create table if not exists public.pair_doodle (
  id boolean primary key default true check (id),
  strokes jsonb not null default '[]'::jsonb check (jsonb_typeof(strokes) = 'array'),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.pair_doodle (id) values (true) on conflict (id) do nothing;

alter table public.pair_doodle enable row level security;
drop policy if exists "Pair members read doodle" on public.pair_doodle;
create policy "Pair members read doodle" on public.pair_doodle
  for select to authenticated using ((select public.is_pair_member()));
revoke all on public.pair_doodle from anon, authenticated;
grant select on public.pair_doodle to authenticated;

create or replace function public.append_doodle_stroke(p_stroke jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare v_row public.pair_doodle%rowtype;
begin
  if not public.is_pair_member() then raise exception 'Pair access required'; end if;
  if jsonb_typeof(p_stroke) <> 'object'
    or jsonb_typeof(p_stroke->'points') <> 'array'
    or jsonb_array_length(p_stroke->'points') > 10000
    or pg_column_size(p_stroke) > 262144 then
    raise exception 'Invalid stroke';
  end if;
  update public.pair_doodle d
    set strokes = case
        when jsonb_array_length(d.strokes) >= 500 then (select coalesce(jsonb_agg(s.value order by s.ordinality), '[]'::jsonb) from jsonb_array_elements(d.strokes) with ordinality as s(value, ordinality) where s.ordinality > 1) || jsonb_build_array(p_stroke)
        else d.strokes || jsonb_build_array(p_stroke)
      end,
      updated_by = (select auth.uid()), updated_at = now()
    where d.id is true returning * into v_row;
  return jsonb_build_object('ok', true, 'updated_at', v_row.updated_at);
end;
$$;
revoke all on function public.append_doodle_stroke(jsonb) from public, anon;
grant execute on function public.append_doodle_stroke(jsonb) to authenticated;

create or replace function public.save_doodle_snapshot(p_strokes jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare v_row public.pair_doodle%rowtype;
begin
  if not public.is_pair_member() then raise exception 'Pair access required'; end if;
  if jsonb_typeof(p_strokes) <> 'array' or jsonb_array_length(p_strokes) > 500 or pg_column_size(p_strokes) > 1500000 then
    raise exception 'Invalid doodle snapshot';
  end if;
  update public.pair_doodle d set strokes = p_strokes, updated_by = (select auth.uid()), updated_at = now()
    where d.id is true returning * into v_row;
  return jsonb_build_object('ok', true, 'updated_at', v_row.updated_at);
end;
$$;
revoke all on function public.save_doodle_snapshot(jsonb) from public, anon;
grant execute on function public.save_doodle_snapshot(jsonb) to authenticated;

create table if not exists public.pair_game (
  id boolean primary key default true check (id),
  board jsonb not null default '[null,null,null,null,null,null,null,null,null]'::jsonb,
  turn text not null default 'him' check (turn in ('him', 'her')),
  status text not null default 'playing' check (status in ('playing', 'won', 'draw')),
  winner text check (winner in ('him', 'her')),
  score jsonb not null default '{"him":0,"her":0,"ties":0}'::jsonb,
  updated_at timestamptz not null default now(),
  check (jsonb_typeof(board) = 'array' and jsonb_array_length(board) = 9)
);
insert into public.pair_game (id) values (true) on conflict (id) do nothing;

alter table public.pair_game enable row level security;
drop policy if exists "Pair members read game" on public.pair_game;
create policy "Pair members read game" on public.pair_game
  for select to authenticated using ((select public.is_pair_member()));
revoke all on public.pair_game from anon, authenticated;
grant select on public.pair_game to authenticated;

create or replace function public.make_tic_tac_toe_move(p_cell_index integer)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_game public.pair_game%rowtype;
  v_player text;
  v_mark text;
  v_next_board jsonb;
  v_line jsonb;
  v_won boolean := false;
  v_status text := 'playing';
  v_winner text := null;
  v_score jsonb;
begin
  v_player := public.get_my_player();
  if p_cell_index is null or p_cell_index < 0 or p_cell_index > 8 then raise exception 'Invalid cell'; end if;
  select * into v_game from public.pair_game g where g.id is true for update;
  if v_game.status <> 'playing' then raise exception 'Round is over'; end if;
  if v_game.turn <> v_player then raise exception 'Not your turn'; end if;
  if v_game.board -> p_cell_index <> 'null'::jsonb then raise exception 'Cell is occupied'; end if;

  v_mark := case when v_player = 'him' then 'X' else 'O' end;
  v_next_board := jsonb_set(v_game.board, array[p_cell_index::text], to_jsonb(v_mark), false);
  for v_line in select value from jsonb_array_elements('[[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]]'::jsonb)
  loop
    if v_next_board ->> ((v_line->>0)::integer) = v_mark
      and v_next_board ->> ((v_line->>1)::integer) = v_mark
      and v_next_board ->> ((v_line->>2)::integer) = v_mark then
      v_won := true;
      exit;
    end if;
  end loop;

  v_score := v_game.score;
  if v_won then
    v_status := 'won';
    v_winner := v_player;
    v_score := jsonb_set(v_score, array[v_player], to_jsonb(coalesce((v_score->>v_player)::integer, 0) + 1), true);
  elsif not (v_next_board @> '[null]'::jsonb) then
    v_status := 'draw';
    v_score := jsonb_set(v_score, '{ties}', to_jsonb(coalesce((v_score->>'ties')::integer, 0) + 1), true);
  end if;

  update public.pair_game set board = v_next_board,
    turn = case when v_status = 'playing' then case when v_player = 'him' then 'her' else 'him' end else v_game.turn end,
    status = v_status, winner = v_winner, score = v_score, updated_at = now()
    where id is true returning * into v_game;
  return to_jsonb(v_game);
end;
$$;
revoke all on function public.make_tic_tac_toe_move(integer) from public, anon;
grant execute on function public.make_tic_tac_toe_move(integer) to authenticated;

create or replace function public.reset_tic_tac_toe()
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare v_game public.pair_game%rowtype;
begin
  if not public.is_pair_member() then raise exception 'Pair access required'; end if;
  update public.pair_game set board = '[null,null,null,null,null,null,null,null,null]'::jsonb,
    turn = 'him', status = 'playing', winner = null, updated_at = now()
    where id is true returning * into v_game;
  return to_jsonb(v_game);
end;
$$;
revoke all on function public.reset_tic_tac_toe() from public, anon;
grant execute on function public.reset_tic_tac_toe() to authenticated;

-- Enable Postgres Changes for the persisted shared state rows.
do $$ begin
  alter publication supabase_realtime add table public.pair_game;
exception when duplicate_object then null;
end $$;

-- Private Realtime Broadcast channels are only usable by authenticated pair members.
drop policy if exists "Pair members receive doodle broadcasts" on realtime.messages;
create policy "Pair members receive doodle broadcasts" on realtime.messages
  for select to authenticated using ((select public.is_pair_member()));
drop policy if exists "Pair members send doodle broadcasts" on realtime.messages;
create policy "Pair members send doodle broadcasts" on realtime.messages
  for insert to authenticated with check ((select public.is_pair_member()));
