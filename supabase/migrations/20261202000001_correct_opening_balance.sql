-- ============================================================
-- One-off correction of the opening balance (everything up to 2026-11-30).
-- Four furniture installments (Aug-Nov 2026) were loaded on 2026-12-02, after the
-- opening was frozen, and showed up as "Cambios en meses cerrados". The owner asked
-- to fold them into the opening instead. Recomputed from the movements, same as the
-- original opening, so the adjustment goes back to exactly zero. The total balance
-- does not change: it already counted them as an adjustment.
-- Only the opening row is touched; there are no regular closings yet.
-- ============================================================

do $$
declare
  h       record;
  v_a     uuid;
  v_b     uuid;
  v_value numeric;
begin
  if exists (select 1 from balance_closings where not is_opening) then
    raise exception 'There are regular closings already; this correction is no longer valid';
  end if;

  for h in select id from households loop
    select min(id::text)::uuid, max(id::text)::uuid into v_a, v_b
      from profiles where household_id = h.id;
    continue when v_a is null or v_a = v_b;

    v_value := shared_balance_ars(h.id, v_a, null, '2026-11-30');

    update balance_closings
       set debtor_id  = case when v_value > 0 then v_b when v_value < 0 then v_a end,
           amount_ars = abs(v_value)
     where household_id = h.id and is_opening and month = '2026-11-01';
  end loop;
end;
$$;
