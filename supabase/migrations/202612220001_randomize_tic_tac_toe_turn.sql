-- Randomize the starting turn for Tic-Tac-Toe on reset.

create or replace function public.reset_tic_tac_toe()
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare v_game public.pair_game%rowtype;
begin
  if not public.is_pair_member() then raise exception 'Pair access required'; end if;
  insert into public.pair_game (id) values (true) on conflict (id) do nothing;
  update public.pair_game set board = '[null,null,null,null,null,null,null,null,null]'::jsonb,
    turn = (array['him', 'her'])[floor(random() * 2 + 1)],
    status = 'playing', winner = null, updated_at = now()
    where id is true returning * into v_game;
  return to_jsonb(v_game);
end;
$$;
revoke all on function public.reset_tic_tac_toe() from public, anon;
grant execute on function public.reset_tic_tac_toe() to authenticated;
