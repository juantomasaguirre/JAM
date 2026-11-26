-- pg_net's default 5s timeout is shorter than fetch-fx-rates takes to answer, so every
-- run logged a timeout even though the function kept going and wrote the rates. Raising
-- it only cleans up the logs; behaviour is unchanged.
select cron.schedule(
  'fetch-fx-rates-daily',
  '0 11 * * *',  -- 08:00 Buenos Aires
  $$
    select net.http_post(
      url     := 'https://fwzzsnczcoztadfvksft.supabase.co/functions/v1/fetch-fx-rates',
      headers := '{"Content-Type": "application/json"}'::jsonb,
      body    := '{}'::jsonb,
      timeout_milliseconds := 30000
    )
  $$
);
