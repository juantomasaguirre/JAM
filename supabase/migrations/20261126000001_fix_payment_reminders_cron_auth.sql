-- Fix send-payment-reminders-daily: it has been getting 401 "Invalid JWT" on every run.
--
-- The job was created by hand (never in a migration) with the service_role key pasted
-- *inside* a placeholder: 'Bearer <eyJ...SERVICE_ROLE_KEY>'. The leftover brackets and
-- suffix made the JWT invalid, so the Edge Function gateway rejected every call. pg_cron
-- still reported 'succeeded' because net.http_post() only enqueues the request.
--
-- The key now lives in Supabase Vault (secret 'service_role_key', created out of band so
-- it never lands in git) and is read at run time instead of being stored in cron.job.

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'service_role_key') then
    raise exception 'Vault secret "service_role_key" is missing. Create it in the Supabase dashboard before applying this migration.';
  end if;
end
$$;

-- cron.schedule() with an existing job name replaces that job's schedule and command.
select cron.schedule(
  'send-payment-reminders-daily',
  '0 12 * * *',  -- 09:00 Buenos Aires
  $$
    select net.http_post(
      url     := 'https://fwzzsnczcoztadfvksft.supabase.co/functions/v1/send-payment-reminders',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || (
          select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key'
        )
      ),
      body    := '{}'::jsonb,
      timeout_milliseconds := 30000
    )
  $$
);
