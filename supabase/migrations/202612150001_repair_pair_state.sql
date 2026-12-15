-- Keep the one-row shared state tables recoverable if someone clears their rows.

insert into public.pair_doodle (id) values (true) on conflict (id) do nothing;
insert into public.pair_game (id) values (true) on conflict (id) do nothing;

create or replace function public.ensure_pair_doodle()
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare v_row public.pair_doodle%rowtype;
begin
  if not public.is_pair_member() then raise exception 'Pair access required'; end if;
  insert into public.pair_doodle (id) values (true) on conflict (id) do nothing;
  select * into v_row from public.pair_doodle where id is true;
  return to_jsonb(v_row);
end;
$$;
revoke all on function public.ensure_pair_doodle() from public, anon;
grant execute on function public.ensure_pair_doodle() to authenticated;

create or replace function public.ensure_pair_game()
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare v_row public.pair_game%rowtype;
begin
  if not public.is_pair_member() then raise exception 'Pair access required'; end if;
  insert into public.pair_game (id) values (true) on conflict (id) do nothing;
  select * into v_row from public.pair_game where id is true;
  return to_jsonb(v_row);
end;
$$;
revoke all on function public.ensure_pair_game() from public, anon;
grant execute on function public.ensure_pair_game() to authenticated;

-- Ensure a cleared row is recreated before any write RPC returns or dereferences it.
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
  insert into public.pair_doodle (id) values (true) on conflict (id) do nothing;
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
  insert into public.pair_doodle (id) values (true) on conflict (id) do nothing;
  update public.pair_doodle d set strokes = p_strokes, updated_by = (select auth.uid()), updated_at = now()
    where d.id is true returning * into v_row;
  return jsonb_build_object('ok', true, 'updated_at', v_row.updated_at);
end;
$$;
revoke all on function public.save_doodle_snapshot(jsonb) from public, anon;
grant execute on function public.save_doodle_snapshot(jsonb) to authenticated;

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
  insert into public.pair_game (id) values (true) on conflict (id) do nothing;
  select * into v_game from public.pair_game g where g.id is true for update;
  if v_game.status <> 'playing' then raise exception 'Round is over'; end if;
  if v_game.turn <> v_player then raise exception 'Not your turn'; end if;
  if v_game.board -> p_cell_index <> 'null'::jsonb then raise exception 'Cell is occupied'; end if;
  v_mark := case when v_player = 'him' then 'X' else 'O' end;
  v_next_board := jsonb_set(v_game.board, array[p_cell_index::text], to_jsonb(v_mark), false);
  for v_line in select value from jsonb_array_elements('[[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]]'::jsonb)
  loop
    if v_next_board ->> ((v_line->>0)::integer) = v_mark and v_next_board ->> ((v_line->>1)::integer) = v_mark and v_next_board ->> ((v_line->>2)::integer) = v_mark then v_won := true; exit; end if;
  end loop;
  v_score := v_game.score;
  if v_won then
    v_status := 'won'; v_winner := v_player;
    v_score := jsonb_set(v_score, array[v_player], to_jsonb(coalesce((v_score->>v_player)::integer, 0) + 1), true);
  elsif not (v_next_board @> '[null]'::jsonb) then
    v_status := 'draw';
    v_score := jsonb_set(v_score, '{ties}', to_jsonb(coalesce((v_score->>'ties')::integer, 0) + 1), true);
  end if;
  update public.pair_game set board = v_next_board, turn = case when v_status = 'playing' then case when v_player = 'him' then 'her' else 'him' end else v_game.turn end, status = v_status, winner = v_winner, score = v_score, updated_at = now()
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
  insert into public.pair_game (id) values (true) on conflict (id) do nothing;
  update public.pair_game set board = '[null,null,null,null,null,null,null,null,null]'::jsonb, turn = 'him', status = 'playing', winner = null, updated_at = now()
    where id is true returning * into v_game;
  return to_jsonb(v_game);
end;
$$;
revoke all on function public.reset_tic_tac_toe() from public, anon;
grant execute on function public.reset_tic_tac_toe() to authenticated;

do $$ begin
  alter publication supabase_realtime add table public.pair_doodle;
exception when duplicate_object then null;
end $$;
