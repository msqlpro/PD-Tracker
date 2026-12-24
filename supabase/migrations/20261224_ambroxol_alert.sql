create or replace function public.ambroxol_alert(p_user uuid, p_now timestamptz default now())
returns jsonb language plpgsql stable set search_path = public as $$
declare
  l timestamp := p_now at time zone 'Europe/London';
  d date := l::date; h int := extract(hour from l);
  is_on boolean; v_slot text; s_from int; s_to int; fb int;
  n int; last_l timestamp; in_slot int; meal_l timestamp; sin_l timestamp; sent boolean; due boolean; txt text[];
begin
  select coalesce((settings->'ambCfg'->>'on')::boolean, true) into is_on from profiles where id = p_user;
  if h < 12 then v_slot := 'breakfast'; s_from := 0; s_to := 12; fb := 10;
  elsif h < 17 then v_slot := 'lunch'; s_from := 12; s_to := 17; fb := 14;
  else v_slot := 'evening'; s_from := 17; s_to := 24; fb := 19; end if;
  select count(*), max(t), count(*) filter (where extract(hour from t) >= s_from and extract(hour from t) < s_to)
    into n, last_l, in_slot
    from (select taken_at at time zone 'Europe/London' t from med_logs where user_id = p_user and med_name ilike '%ambroxol%'
          and taken_at > p_now - interval '36 hours' and coalesce(source,'logged') <> 'estimated') x where t::date = d;
  select max(t) into meal_l from (select logged_at at time zone 'Europe/London' t from meals where user_id = p_user
          and logged_at > p_now - interval '36 hours' and coalesce(source,'logged') <> 'estimated' and calories >= 100) x
    where t::date = d and t <= l and extract(hour from t) >= s_from;
  select max(t) into sin_l from (select taken_at at time zone 'Europe/London' t from med_logs where user_id = p_user
          and med_name ~* 'sinemet|levodopa|careldopa' and taken_at > p_now - interval '36 hours') x where t::date = d and t <= l;
  sent := exists (select 1 from nudge_alerts a where a.user_id = p_user and a.day = d and a.kind = 'ambroxol' and a.slot = v_slot);
  due := coalesce(is_on, false) and h >= 8 and n < 3 and in_slot = 0 and not sent
         and (last_l is null or l - last_l >= interval '3 hours') and (meal_l is not null or h >= fb);
  txt := array['No Ambroxol logged for ' || case v_slot when 'evening' then 'your evening meal' else v_slot end || ' yet.'
    || case when meal_l is not null then ' You logged food at ' || to_char(meal_l,'HH24:MI') || '.' else '' end
    || ' If you have taken it, log it in PD Tracker. If not, take it with food.'];
  if sin_l is not null and l < sin_l + interval '30 minutes' then
    txt := txt || ('You took Sinemet at ' || to_char(sin_l,'HH24:MI') || ', so wait until ' || to_char(sin_l + interval '30 minutes','HH24:MI') || ' to eat and have it then.');
  end if;
  txt := txt || (n || ' of 3 logged today. If you miss one, do not double up.');
  return jsonb_build_object('due', due, 'day', d, 'slot', v_slot, 'taken', n, 'headline',
    '💊 Ambroxol with ' || case v_slot when 'evening' then 'your evening meal' else v_slot end || ': not logged yet', 'text', to_jsonb(txt));
end $$;
revoke all on function public.ambroxol_alert(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.ambroxol_alert(uuid, timestamptz) to service_role;
