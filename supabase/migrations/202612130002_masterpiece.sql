-- Reserve 10.0 for unanimous perfect scores, even after rounding.
create or replace function public.episode_grid_scores(episode_ids bigint[])
returns table (id bigint, average numeric, mine numeric)
language sql stable security definer set search_path = '' as $$
  select episode_id, case when min(score) = 100 then 10.0 else least(9.9, round(avg(score)/10,1)) end,
         max(score) filter (where user_id = auth.uid()) / 10.0
  from public.episode_votes where episode_id = any(episode_ids[1:250])
  group by episode_id;
$$;
revoke all on function public.episode_grid_scores(bigint[]) from public;
grant execute on function public.episode_grid_scores(bigint[]) to anon, authenticated;

create or replace function public.episode_vote_summary(target_episode bigint)
returns jsonb language sql stable security definer set search_path = '' as $$
  with counts as (
    select score, count(*) as votes, max(score) filter (where user_id = auth.uid()) as mine
    from public.episode_votes where episode_id = target_episode group by score
  ), bins as (
    select round(score / 10.0)::int as bucket, sum(votes) as votes
    from counts group by 1
  )
  select jsonb_build_object(
    'count', coalesce(sum(votes), 0),
    'average', case when min(score) is null then null when min(score) = 100 then 10.0 else least(9.9, round(sum(score * votes) / nullif(sum(votes), 0) / 10, 1)) end,
    'mine', max(mine) / 10.0,
    'bins', (select jsonb_agg(coalesce(b.votes, 0) order by n)
             from generate_series(1, 10) n left join bins b on b.bucket = n)
  ) from counts;
$$;
revoke all on function public.episode_vote_summary(bigint) from public;
grant execute on function public.episode_vote_summary(bigint) to anon, authenticated;
