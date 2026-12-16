-- Shared, private turn-based state for Bingo and Archery.
-- All mutations go through member-checked RPCs; clients receive updates via Postgres Changes.

create table if not exists public.pair_bingo (
  id boolean primary key default true check (id),
  state jsonb not null default '{"initialized":false}'::jsonb,
  updated_at timestamptz not null default now()
);
insert into public.pair_bingo (id) values (true) on conflict (id) do nothing;
alter table public.pair_bingo enable row level security;
drop policy if exists "Pair members read Bingo" on public.pair_bingo;
create policy "Pair members read Bingo" on public.pair_bingo
  for select to authenticated using ((select public.is_pair_member()));
revoke all on public.pair_bingo from anon, authenticated;
grant select on public.pair_bingo to authenticated;

create or replace function public.ensure_pair_bingo()
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_row public.pair_bingo%rowtype;
  v_player text;
  v_numbers jsonb;
begin
  v_player := public.get_my_player();
  insert into public.pair_bingo (id) values (true) on conflict (id) do nothing;
  select * into v_row from public.pair_bingo where id is true for update;
  if v_row.state->>'initialized' is distinct from 'true' then
    select jsonb_agg(n order by random()) into v_numbers from generate_series(1, 25) as n;
    update public.pair_bingo set state = jsonb_build_object(
      'initialized', true,
      'numbers', v_numbers,
      'marks', jsonb_build_object('him', '[]'::jsonb, 'her', '[]'::jsonb),
      'turn', v_player,
      'status', 'playing',
      'winner', null,
      'scores', jsonb_build_object('him', 0, 'her', 0)
    ), updated_at = now() where id is true returning * into v_row;
  end if;
  return to_jsonb(v_row);
end;
$$;
revoke all on function public.ensure_pair_bingo() from public, anon;
grant execute on function public.ensure_pair_bingo() to authenticated;

create or replace function public.make_pair_bingo_pick(p_cell_index integer)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_row public.pair_bingo%rowtype;
  v_state jsonb;
  v_player text;
  v_marks jsonb;
  v_next_marks jsonb;
  v_scores jsonb;
  v_lines jsonb := '[[0,1,2,3,4],[5,6,7,8,9],[10,11,12,13,14],[15,16,17,18,19],[20,21,22,23,24],[0,5,10,15,20],[1,6,11,16,21],[2,7,12,17,22],[3,8,13,18,23],[4,9,14,19,24],[0,6,12,18,24],[4,8,12,16,20]]'::jsonb;
  v_won boolean;
  v_full boolean;
  v_status text := 'playing';
  v_winner text := null;
begin
  v_player := public.get_my_player();
  if p_cell_index is null or p_cell_index < 0 or p_cell_index > 24 then raise exception 'Invalid Bingo square'; end if;
  insert into public.pair_bingo (id) values (true) on conflict (id) do nothing;
  select * into v_row from public.pair_bingo where id is true for update;
  v_state := v_row.state;
  if v_state->>'initialized' is distinct from 'true' then raise exception 'Bingo is not ready'; end if;
  if v_state->>'status' <> 'playing' then raise exception 'Round is over'; end if;
  if v_state->>'turn' <> v_player then raise exception 'Not your turn'; end if;
  v_marks := coalesce(v_state->'marks'->v_player, '[]'::jsonb);
  if v_marks @> jsonb_build_array(p_cell_index) then raise exception 'Square already marked'; end if;
  if coalesce(v_state->'marks'->case when v_player = 'him' then 'her' else 'him' end, '[]'::jsonb) @> jsonb_build_array(p_cell_index) then raise exception 'Square already marked'; end if;

  v_next_marks := v_marks || jsonb_build_array(p_cell_index);
  select exists (
    select 1 from jsonb_array_elements(v_lines) as line(value)
    where not exists (
      select 1 from jsonb_array_elements_text(line.value) as cell(value)
      where not (v_next_marks @> jsonb_build_array(cell.value::integer))
    )
  ) into v_won;
  v_full := jsonb_array_length(v_next_marks) + jsonb_array_length(coalesce(v_state->'marks'->case when v_player = 'him' then 'her' else 'him' end, '[]'::jsonb)) >= 25;
  v_state := jsonb_set(v_state, array['marks', v_player], v_next_marks, true);
  if v_won then
    v_status := 'won'; v_winner := v_player;
    v_scores := coalesce(v_state->'scores', '{"him":0,"her":0}'::jsonb);
    v_scores := jsonb_set(v_scores, array[v_player], to_jsonb(coalesce((v_scores->>v_player)::integer, 0) + 1), true);
    v_state := jsonb_set(v_state, '{scores}', v_scores, true);
    v_state := jsonb_set(v_state, '{winner}', to_jsonb(v_player), true);
    v_state := jsonb_set(v_state, '{status}', to_jsonb(v_status), true);
  elsif v_full then
    v_state := jsonb_set(v_state, '{winner}', 'null'::jsonb, true);
    v_state := jsonb_set(v_state, '{status}', to_jsonb('draw'), true);
  else
    v_state := jsonb_set(v_state, '{turn}', to_jsonb(case when v_player = 'him' then 'her' else 'him' end), true);
  end if;
  update public.pair_bingo set state = v_state, updated_at = now() where id is true returning * into v_row;
  return to_jsonb(v_row);
end;
$$;
revoke all on function public.make_pair_bingo_pick(integer) from public, anon;
grant execute on function public.make_pair_bingo_pick(integer) to authenticated;

create or replace function public.reset_pair_bingo()
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_row public.pair_bingo%rowtype;
  v_numbers jsonb;
  v_scores jsonb;
  v_turn text;
begin
  perform public.get_my_player();
  insert into public.pair_bingo (id) values (true) on conflict (id) do nothing;
  select * into v_row from public.pair_bingo where id is true for update;
  select jsonb_agg(n order by random()) into v_numbers from generate_series(1, 25) as n;
  v_scores := coalesce(v_row.state->'scores', '{"him":0,"her":0}'::jsonb);
  v_turn := case when v_row.state->>'turn' = 'him' then 'her' else 'him' end;
  update public.pair_bingo set state = jsonb_build_object(
    'initialized', true,
    'numbers', v_numbers,
    'marks', jsonb_build_object('him', '[]'::jsonb, 'her', '[]'::jsonb),
    'turn', v_turn,
    'status', 'playing',
    'winner', null,
    'scores', v_scores
  ), updated_at = now() where id is true returning * into v_row;
  return to_jsonb(v_row);
end;
$$;
revoke all on function public.reset_pair_bingo() from public, anon;
grant execute on function public.reset_pair_bingo() to authenticated;

create table if not exists public.pair_archery (
  id boolean primary key default true check (id),
  state jsonb not null default '{"initialized":false}'::jsonb,
  turn text not null default 'him' check (turn in ('him', 'her')),
  revision bigint not null default 0,
  updated_at timestamptz not null default now()
);
insert into public.pair_archery (id) values (true) on conflict (id) do nothing;
alter table public.pair_archery enable row level security;
drop policy if exists "Pair members read Archery" on public.pair_archery;
create policy "Pair members read Archery" on public.pair_archery
  for select to authenticated using ((select public.is_pair_member()));
revoke all on public.pair_archery from anon, authenticated;
grant select on public.pair_archery to authenticated;

create or replace function public.ensure_pair_archery()
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare v_row public.pair_archery%rowtype;
begin
  perform public.get_my_player();
  insert into public.pair_archery (id) values (true) on conflict (id) do nothing;
  select * into v_row from public.pair_archery where id is true;
  return to_jsonb(v_row);
end;
$$;
revoke all on function public.ensure_pair_archery() from public, anon;
grant execute on function public.ensure_pair_archery() to authenticated;

create or replace function public.initialize_pair_archery(p_state jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_row public.pair_archery%rowtype;
  v_turn text;
begin
  perform public.get_my_player();
  if p_state is null or jsonb_typeof(p_state) <> 'object' or pg_column_size(p_state) > 800000
    or p_state->>'initialized' <> 'true'
    or coalesce(p_state->>'activePlayer', '') not in ('0', '1')
    or coalesce(jsonb_typeof(p_state->'players'), '') <> 'array'
    or jsonb_array_length(case when jsonb_typeof(p_state->'players') = 'array' then p_state->'players' else '[]'::jsonb end) <> 2
    or coalesce(jsonb_typeof(p_state->'obstacles'), '') <> 'array'
  then raise exception 'Invalid Archery state'; end if;
  v_turn := case when p_state->>'activePlayer' = '0' then 'him' else 'her' end;
  insert into public.pair_archery (id) values (true) on conflict (id) do nothing;
  select * into v_row from public.pair_archery where id is true for update;
  if v_row.state->>'initialized' is distinct from 'true' then
    update public.pair_archery set state = p_state, turn = v_turn, revision = revision + 1, updated_at = now()
      where id is true returning * into v_row;
  end if;
  return to_jsonb(v_row);
end;
$$;
revoke all on function public.initialize_pair_archery(jsonb) from public, anon;
grant execute on function public.initialize_pair_archery(jsonb) to authenticated;

create or replace function public.save_pair_archery_turn(p_actor text, p_expected_revision bigint, p_state jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_row public.pair_archery%rowtype;
  v_player text;
  v_next_turn text;
begin
  v_player := public.get_my_player();
  if p_actor is null or p_actor <> v_player then raise exception 'Only the active player can submit this turn'; end if;
  if p_state is null or jsonb_typeof(p_state) <> 'object' or pg_column_size(p_state) > 800000
    or p_state->>'initialized' <> 'true'
    or coalesce(p_state->>'activePlayer', '') not in ('0', '1')
    or coalesce(p_state->>'phase', '') not in ('AIMING', 'GAME_OVER')
    or coalesce(jsonb_typeof(p_state->'players'), '') <> 'array'
    or jsonb_array_length(case when jsonb_typeof(p_state->'players') = 'array' then p_state->'players' else '[]'::jsonb end) <> 2
    or coalesce(jsonb_typeof(p_state->'obstacles'), '') <> 'array'
  then raise exception 'Invalid Archery state'; end if;
  v_next_turn := case when p_state->>'activePlayer' = '0' then 'him' else 'her' end;
  select * into v_row from public.pair_archery where id is true for update;
  if v_row.state->>'initialized' is distinct from 'true' then raise exception 'Archery is not initialized'; end if;
  if v_row.turn <> v_player then raise exception 'Not your turn'; end if;
  if v_row.revision <> p_expected_revision then raise exception 'This turn is out of date. Refresh the game.'; end if;
  update public.pair_archery set state = p_state, turn = v_next_turn, revision = revision + 1, updated_at = now()
    where id is true returning * into v_row;
  return to_jsonb(v_row);
end;
$$;
revoke all on function public.save_pair_archery_turn(text, bigint, jsonb) from public, anon;
grant execute on function public.save_pair_archery_turn(text, bigint, jsonb) to authenticated;

create or replace function public.reset_pair_archery(p_state jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_row public.pair_archery%rowtype;
  v_turn text;
begin
  perform public.get_my_player();
  if p_state is null or jsonb_typeof(p_state) <> 'object' or pg_column_size(p_state) > 800000
    or p_state->>'initialized' <> 'true'
    or coalesce(p_state->>'activePlayer', '') not in ('0', '1')
    or coalesce(p_state->>'phase', '') <> 'AIMING'
    or coalesce(jsonb_typeof(p_state->'players'), '') <> 'array'
    or jsonb_array_length(case when jsonb_typeof(p_state->'players') = 'array' then p_state->'players' else '[]'::jsonb end) <> 2
    or coalesce(jsonb_typeof(p_state->'obstacles'), '') <> 'array'
  then raise exception 'Invalid Archery state'; end if;
  v_turn := case when p_state->>'activePlayer' = '0' then 'him' else 'her' end;
  insert into public.pair_archery (id) values (true) on conflict (id) do nothing;
  update public.pair_archery set state = p_state, turn = v_turn, revision = revision + 1, updated_at = now()
    where id is true returning * into v_row;
  return to_jsonb(v_row);
end;
$$;
revoke all on function public.reset_pair_archery(jsonb) from public, anon;
grant execute on function public.reset_pair_archery(jsonb) to authenticated;

do $$ begin
  alter publication supabase_realtime add table public.pair_bingo;
exception when duplicate_object then null;
end $$;
do $$ begin
  alter publication supabase_realtime add table public.pair_archery;
exception when duplicate_object then null;
end $$;
