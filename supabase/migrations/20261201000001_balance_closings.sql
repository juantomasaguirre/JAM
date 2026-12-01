-- ============================================================
-- Monthly closings of the shared balance.
-- Each closed month freezes its balance in ARS. Clients can only read this table:
-- the only way to write it is close_balance_month(), which computes the number itself
-- so a closing never depends on arithmetic done on a phone.
-- ============================================================

create table balance_closings (
  id           uuid           primary key default gen_random_uuid(),
  household_id uuid           not null references households(id),
  -- First day of the closed month. The opening row covers everything up to its month.
  month        date           not null check (month = date_trunc('month', month)::date),
  is_opening   boolean        not null default false,
  -- Who owes whom after this month; null only when the month nets to exactly zero.
  debtor_id    uuid           references profiles(id),
  amount_ars   numeric(14,2)  not null check (amount_ars >= 0),
  closed_by    uuid           references profiles(id),
  closed_at    timestamptz    not null default now(),
  unique (household_id, month),
  constraint debtor_matches_amount check ((amount_ars = 0) = (debtor_id is null))
);

alter table balance_closings enable row level security;

-- Read-only for clients on purpose: no insert/update/delete policies.
create policy "balance_closings: select"
  on balance_closings for select
  using (household_id = current_household_id());

-- ----------------------------------------------------------------
-- Shared balance in ARS from p_user's point of view (positive = p_user is owed),
-- over movements with occurred_on in [p_from, p_to] (null = unbounded).
-- Same rule as the dashboard: loan counts in full, shared counts half, kind is ignored.
-- USD converts at the MEP sell rate of the movement's date, with carry-forward.
-- SECURITY INVOKER: called by a client it only sees what RLS lets that client see.
-- ----------------------------------------------------------------
create or replace function shared_balance_ars(
  p_household uuid, p_user uuid, p_from date, p_to date
) returns numeric
language plpgsql stable set search_path = public as $$
declare
  v_missing int;
  v_total   numeric;
begin
  with m as (
    select mv.*,
           case when mv.currency = 'USD' then
             (select r.sell from fx_rates r
               where r.dollar_type = 'mep' and r.sell is not null
                 and r.rate_date <= mv.occurred_on
               order by r.rate_date desc limit 1)
           end as mep
    from movements mv
    where mv.household_id = p_household
      and mv.scope in ('shared', 'loan')
      and (p_from is null or mv.occurred_on >= p_from)
      and (p_to   is null or mv.occurred_on <= p_to)
  )
  select count(*) filter (where currency = 'USD' and mep is null),
         coalesce(sum(
           case when paid_by = p_user then 1 else -1 end
           * case when scope = 'loan' then 1 else 0.5 end
           * case when currency = 'USD' then amount * mep else amount end
         ), 0)
    into v_missing, v_total
  from m;

  -- Never freeze or show a number built on an invented rate (CLAUDE.md rule 7).
  if v_missing > 0 then
    raise exception 'Hay % movimiento(s) en USD sin cotización MEP para su fecha', v_missing;
  end if;

  return round(v_total, 2);
end;
$$;

-- ----------------------------------------------------------------
-- Closes one month. Callable by either member. Validates that the month already
-- ended (Argentina time), that it is the next one after the last closing, and
-- computes the amount so that closings always add up to the movements: anything
-- loaded late into an already closed month lands in this closing as an adjustment.
-- SECURITY DEFINER because clients have no insert policy on balance_closings.
-- ----------------------------------------------------------------
create or replace function close_balance_month(p_month date)
returns balance_closings
language plpgsql security definer set search_path = public as $$
declare
  v_user      uuid := auth.uid();
  v_household uuid := current_household_id();
  v_month     date := date_trunc('month', p_month)::date;
  v_month_end date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
  v_today     date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  v_other     uuid;
  v_last      date;
  v_closed    numeric;
  v_value     numeric;
  v_row       balance_closings;
begin
  if v_user is null or v_household is null then
    raise exception 'No autenticado';
  end if;

  if v_month_end >= v_today then
    raise exception 'El mes todavía no terminó';
  end if;

  select id into v_other from profiles
   where household_id = v_household and id <> v_user;
  if v_other is null then
    raise exception 'El hogar no tiene otro miembro';
  end if;

  -- Serialize concurrent closes for this household (both tapping the button at once).
  perform pg_advisory_xact_lock(hashtext('balance_closings:' || v_household::text));

  select max(month) into v_last from balance_closings where household_id = v_household;
  if v_last is null then
    raise exception 'Falta el saldo inicial';
  end if;
  if v_month <> (v_last + interval '1 month')::date then
    raise exception 'El próximo mes a cerrar es %', to_char(v_last + interval '1 month', 'MM/YYYY');
  end if;

  select coalesce(sum(case when debtor_id = v_user then -amount_ars else amount_ars end), 0)
    into v_closed
  from balance_closings where household_id = v_household;

  v_value := shared_balance_ars(v_household, v_user, null, v_month_end) - v_closed;

  insert into balance_closings (household_id, month, debtor_id, amount_ars, closed_by)
  values (
    v_household, v_month,
    case when v_value > 0 then v_other when v_value < 0 then v_user end,
    abs(v_value), v_user
  )
  returning * into v_row;

  return v_row;
end;
$$;

revoke execute on function close_balance_month(date) from public, anon;
grant execute on function close_balance_month(date) to authenticated;

-- ----------------------------------------------------------------
-- Opening balance: everything up to 2026-11-30, computed from the movements
-- themselves so the first adjustment starts at exactly zero.
-- ----------------------------------------------------------------
do $$
declare
  h       record;
  v_a     uuid;
  v_b     uuid;
  v_value numeric;
begin
  for h in select id from households loop
    select min(id::text)::uuid, max(id::text)::uuid into v_a, v_b
      from profiles where household_id = h.id;
    continue when v_a is null or v_a = v_b;

    v_value := shared_balance_ars(h.id, v_a, null, '2026-11-30');

    insert into balance_closings (household_id, month, is_opening, debtor_id, amount_ars)
    values (
      h.id, '2026-11-01', true,
      case when v_value > 0 then v_b when v_value < 0 then v_a end,
      abs(v_value)
    );
  end loop;
end;
$$;
