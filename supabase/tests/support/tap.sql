-- Tiny TAP-style helpers (pgTAP is not required). Each call returns one output line.
create schema if not exists tap;
grant usage on schema tap to public;

create or replace function tap.ok(p_cond boolean, p_desc text) returns text language sql as $$
  select case when coalesce(p_cond, false) then 'ok - ' else 'not ok - ' end || p_desc
$$;
create or replace function tap.is(p_actual anyelement, p_expected anyelement, p_desc text) returns text language sql as $$
  select case when p_actual is not distinct from p_expected then 'ok - ' || p_desc
    else 'not ok - ' || p_desc || E'\n#   got:      ' || coalesce(p_actual::text, 'NULL')
                              || E'\n#   expected: ' || coalesce(p_expected::text, 'NULL') end
$$;
-- Runs p_sql in the CURRENT role and expects an error whose message contains p_like (or any error if null).
create or replace function tap.throws(p_sql text, p_like text, p_desc text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'not ok - ' || p_desc || E'\n#   expected an error, got none';
exception when others then
  if p_like is null or sqlerrm ilike '%' || p_like || '%' then return 'ok - ' || p_desc; end if;
  return 'not ok - ' || p_desc || E'\n#   wrong error: ' || sqlerrm;
end $$;
-- Run as an app user: tap.login('<uuid>') then later `reset role;`
create or replace function tap.login(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
