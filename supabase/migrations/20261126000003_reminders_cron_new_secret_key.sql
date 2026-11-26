-- Move send-payment-reminders-daily from the legacy service_role JWT to the new secret
-- API key (legacy keys are retired in early 2027).
--
-- The new keys are not JWTs: they go in the `apikey` header, never in
-- `Authorization: Bearer` (the gateway would try to parse them and answer 401 Invalid
-- JWT). The function now runs with verify_jwt = false and checks the key itself.
--
-- Vault secret 'secret_api_key' holds the sb_secret_... key. Like 'service_role_key',
-- it is created from the dashboard and never written in a migration.

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'secret_api_key') then
    raise exception 'Vault secret "secret_api_key" is missing. Create it in the Supabase dashboard before applying this migration.';
  end if;
end
$$;

select cron.schedule(
  'send-payment-reminders-daily',
  '0 12 * * *',  -- 09:00 Buenos Aires
  $$
    select net.http_post(
      url     := 'https://fwzzsnczcoztadfvksft.supabase.co/functions/v1/send-payment-reminders',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'secret_api_key')
      ),
      body    := '{}'::jsonb,
      timeout_milliseconds := 30000
    )
  $$
);
