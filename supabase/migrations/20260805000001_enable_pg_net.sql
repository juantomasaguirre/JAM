-- Enable pg_net, required by the fetch-fx-rates-daily cron job.
--
-- Migration 20260609000003 scheduled a job whose command calls net.http_post(),
-- but never enabled the extension that provides it. cron.schedule() stores the
-- command as plain text and does not validate it, so the job was created and ran
-- on time every day since 2026-06-09 while always failing with
-- 'ERROR: schema "net" does not exist'. fx_rates was never populated automatically.
create extension if not exists pg_net;
