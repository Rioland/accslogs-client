-- Bulk accounts: follow the live USD -> NGN market rate automatically.
--
-- rate_mode = 'auto'   -> prices use auto_rate, refreshed from a public rate
--                         feed every few hours by the bulk reconcile job.
--                         usd_ngn_rate becomes the FALLBACK, used only when the
--                         live rate is missing or more than 48 hours old.
-- rate_mode = 'manual' -> prices use usd_ngn_rate, as before.
--
-- Safe to re-run: every change is guarded.

alter table public.bulk_account_settings
  add column if not exists rate_mode            text not null default 'manual',
  add column if not exists auto_rate            numeric(12, 4),
  add column if not exists auto_rate_date       date,
  add column if not exists auto_rate_source     text,
  add column if not exists auto_rate_fetched_at timestamptz,  -- last SUCCESSFUL refresh
  add column if not exists auto_rate_checked_at timestamptz,  -- last attempt, success or not
  add column if not exists auto_rate_error      text;         -- why the last attempt failed

do $$ begin
  alter table public.bulk_account_settings
    add constraint bulk_settings_rate_mode_chk check (rate_mode in ('manual', 'auto'));
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.bulk_account_settings
    add constraint bulk_settings_auto_rate_chk check (auto_rate is null or auto_rate > 0);
exception when duplicate_object then null; end $$;

comment on column public.bulk_account_settings.usd_ngn_rate is
  'Manual naira-per-dollar rate. In auto mode this is only the fallback when the live rate is unavailable.';

-- The owner chose to follow the live rate (Dec 2026). Only flips on the first
-- run, so re-running this file never overrides a later switch back to manual.
update public.bulk_account_settings
   set rate_mode = 'auto'
 where id = 1
   and auto_rate_checked_at is null
   and rate_mode = 'manual';
