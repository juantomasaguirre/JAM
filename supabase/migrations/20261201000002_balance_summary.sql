-- ============================================================
-- Shared balance summary for the dashboard, from the caller's point of view
-- (positive = the caller is owed). total = closed_total + adjustments + open_total.
--
-- adjustments: how much the movements of already closed months changed since they
-- were closed (loaded late, edited or deleted). Normally zero; the next closing
-- absorbs it.
-- open_total: movements after the last closed month (every month not closed yet).
--
-- SECURITY INVOKER: it reads through the caller's RLS, so it can never see the
-- other member's individual movements (shared_balance_ars only reads shared/loan anyway).
-- ============================================================

create or replace function balance_summary()
returns table (
  closed_total        numeric,
  adjustments         numeric,
  open_total          numeric,
  total               numeric,
  last_closed_month   date,
  next_month_to_close date,
  can_close           boolean
)
language plpgsql stable set search_path = public as $$
declare
  v_user      uuid := auth.uid();
  v_household uuid := current_household_id();
  v_today     date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  v_last_end  date;
begin
  if v_user is null or v_household is null then
    raise exception 'No autenticado';
  end if;

  select coalesce(sum(case when b.debtor_id = v_user then -b.amount_ars else b.amount_ars end), 0),
         max(b.month)
    into closed_total, last_closed_month
  from balance_closings b where b.household_id = v_household;

  if last_closed_month is null then
    raise exception 'Falta el saldo inicial';
  end if;

  v_last_end := (last_closed_month + interval '1 month - 1 day')::date;

  adjustments := shared_balance_ars(v_household, v_user, null, v_last_end) - closed_total;
  open_total  := shared_balance_ars(v_household, v_user, v_last_end + 1, null);
  total       := closed_total + adjustments + open_total;

  next_month_to_close := (last_closed_month + interval '1 month')::date;
  can_close := (next_month_to_close + interval '1 month - 1 day')::date < v_today;

  return next;
end;
$$;

revoke execute on function balance_summary() from public, anon;
grant execute on function balance_summary() to authenticated;
