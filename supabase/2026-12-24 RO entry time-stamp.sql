-- Run once in Supabase › SQL Editor (adds the RO entry time-stamp to Pending Release)

-- ---------- RO entry time-stamp (added 24.12.2026) ----------
-- entered_at = when the RO / HT entry was first saved in the app (blank for ROs moved in from the old Excel)
alter table public.master add column if not exists entered_at timestamptz;
update public.master m set entered_at = a.at
  from (select app_no, min(at) as at from public.activity where action in ('ro_created', 'ht_created') group by app_no) a
  where a.app_no = m.app_no and m.entered_at is null;

-- Pending release list: now also returns entered_at
drop function if exists public.pending_list();
create or replace function public.pending_list()
returns table (
  app_no text, name text, cons text, pv text, ex text, cl text, div text, sdn text, village text,
  ro_date text, remark text, eurja text, tariff text, updated_by text, updated_at timestamptz,
  portal_status text, portal_meter_date text, conn_type text, entered_at timestamptz
)
language sql stable security definer set search_path = public as $$
  select m.app_no, m.name, m.cons, m.pv, m.ex, m.cl, m.div, m.sdn, m.village,
         m.ro_date, m.remark, m.eurja, m.tariff, m.updated_by, m.updated_at,
         g.status, g.meter_date, m.conn_type, m.entered_at
  from public.master m
  left join public.geda g on g.app_key = m.app_key
  where lower(trim(coalesce(m.bidir, ''))) = 'pending'
  order by m.ro_date nulls last, m.app_no;
$$;

revoke all on function public.pending_list() from public;
grant execute on function public.pending_list() to anon, authenticated;
