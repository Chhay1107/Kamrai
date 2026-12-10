-- Data for the nightly Telegram report + pg_cron schedule.

-- One jsonb array element per shop that had at least one non-voided sale on p_date.
-- Shops with no sales are skipped here, so the Edge Function never messages them.
create function public.nightly_report_payload(
  p_date date default (now() at time zone 'Asia/Phnom_Penh')::date)
returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'shop_id', s.id,
    'shop_name', s.name,
    'date', p_date,
    'summary', (select jsonb_agg(to_jsonb(d)) from public.daily_summary(s.id, p_date) d),
    'top_items', coalesce((select jsonb_agg(to_jsonb(t)) from public.daily_top_items(s.id, p_date, 3) t), '[]'::jsonb),
    'low_stock', coalesce((select jsonb_agg(to_jsonb(l)) from public.low_stock_items(s.id, 10) l), '[]'::jsonb),
    'cash_closing', (select jsonb_build_object(
        'expected_usd_minor', c.expected_usd_minor, 'expected_khr_minor', c.expected_khr_minor,
        'counted_usd_minor', c.counted_usd_minor, 'counted_khr_minor', c.counted_khr_minor,
        'diff_usd_minor', c.diff_usd_minor, 'diff_khr_minor', c.diff_khr_minor)
      from public.cash_closings c where c.shop_id = s.id and c.business_date = p_date),
    'recipients', coalesce((select jsonb_agg(jsonb_build_object('telegram_id', u.telegram_id, 'language', u.language))
      from public.shop_members m join public.app_users u on u.id = m.user_id where m.shop_id = s.id), '[]'::jsonb)
  )), '[]'::jsonb)
  from public.shops s
  where exists (select 1 from public.sales x
                where x.shop_id = s.id and x.business_date = p_date and x.status <> 'voided')
$$;
revoke execute on function public.nightly_report_payload(date) from public, anon, authenticated;
grant execute on function public.nightly_report_payload(date) to service_role;

-- 14:00 UTC = 21:00 Asia/Phnom_Penh (no DST). Needs pg_cron + pg_net + two Vault secrets
-- (project_url, service_role_key). On a database without pg_cron (e.g. plain Postgres in tests)
-- this migration does nothing and says so.
do $$
begin
  begin
    create extension if not exists pg_cron;
    create extension if not exists pg_net;
  exception when others then
    raise notice 'could not enable pg_cron/pg_net (%).', sqlerrm;
  end;
  if exists (select 1 from pg_extension where extname = 'pg_cron')
     and exists (select 1 from pg_extension where extname = 'pg_net') then
    perform cron.unschedule('kamrai-nightly-report')
      where exists (select 1 from cron.job where jobname = 'kamrai-nightly-report');
    perform cron.schedule('kamrai-nightly-report', '0 14 * * *', $job$
      select net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/nightly-report',
        headers := jsonb_build_object('Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key')),
        body := '{}'::jsonb)
    $job$);
  else
    raise notice 'pg_cron/pg_net not installed: nightly report NOT scheduled. Enable both extensions, then re-run this statement (see README).';
  end if;
end $$;
