-- Additive migration: raise shared-NAT hackathon quotas, allow chat/summarize
-- resources, avoid FOR UPDATE locks on read-only polling, and index expires_at.
begin;

alter table simply_private.simply_quota
  drop constraint if exists simply_quota_resource_check;

alter table simply_private.simply_quota
  add constraint simply_quota_resource_check
  check (resource in ('voice', 'transcribe', 'extract', 'chat', 'summarize'));

create index if not exists simply_spaces_expires_idx
  on simply_private.simply_spaces (expires_at);

create index if not exists simply_sessions_expires_idx
  on simply_private.simply_sessions (expires_at);

create index if not exists simply_pairs_expires_idx
  on simply_private.simply_pairs (expires_at);

create index if not exists simply_usage_space_created_idx
  on simply_private.simply_usage (space_id, created_at desc);

-- Cap usage returned per poll to the latest 200 entries so payloads stay bounded.
create or replace function simply_private.workspace(s uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('data', jsonb_build_object(
    'cases', coalesce((select jsonb_agg(simply_private.case_file(c) order by c.created_at desc, c.id)
                       from simply_private.simply_cases c where c.space_id = s), '[]'::jsonb),
    'actions', coalesce((select jsonb_agg(simply_private.current_action(a) order by a.id)
                         from simply_private.simply_actions a where a.space_id = s), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(e.event order by e.seq desc)
                        from simply_private.simply_events e where e.space_id = s), '[]'::jsonb),
    'usage', coalesce((select jsonb_agg(recent.measurement order by recent.created_at desc, recent.id)
                       from (
                         select u.measurement, u.created_at, u.id
                         from simply_private.simply_usage u
                         where u.space_id = s
                         order by u.created_at desc, u.id
                         limit 200
                       ) recent), '[]'::jsonb),
    'policy', jsonb_build_object('version', p.version, 'mode', p.mode, 'autoCents', p.auto_cents,
                                 'financeCents', p.finance_cents, 'quoteCents', p.quote_cents)
  ))
  from simply_private.simply_policies p where p.space_id = s order by p.version desc limit 1;
$$;

revoke all on function simply_private.workspace(uuid) from public, anon, authenticated, service_role;

create or replace function simply_private.admit(s uuid, request_hash text, payload jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  resource_name text := payload ->> 'resource';
  visitor text := payload ->> 'visitor';
  limits record;
  admitted_at timestamptz;
  total integer;
  personal integer;
begin
  -- Per-session visitor hashes prevent shared venue Wi-Fi NAT from blocking judges.
  select * into limits from (values
    ('voice', 1, 10, 80),
    ('transcribe', 2, 15, 100),
    ('extract', 3, 25, 160),
    ('chat', 4, 40, 240),
    ('summarize', 5, 20, 120)
  ) as cap(resource, lock_id, per_visitor, overall) where cap.resource = resource_name;
  if not found or coalesce(visitor, '') !~ '^[0-9a-f]{64}$' then
    return '{"error":"invalid"}';
  end if;

  perform pg_advisory_xact_lock(20261219, limits.lock_id);
  admitted_at := clock_timestamp();
  select count(*), count(*) filter (where q.visitor_hash = visitor) into total, personal
    from simply_private.simply_quota q
    where q.resource = resource_name and q.created_at > admitted_at - interval '1 minute';
  if total >= limits.overall or personal >= limits.per_visitor then
    return '{"error":"limited"}';
  end if;

  insert into simply_private.simply_quota (space_id, resource, visitor_hash, request_hash, request_id, created_at)
  values (s, resource_name, visitor, request_hash, (payload ->> 'requestId')::uuid, admitted_at)
  on conflict do nothing;
  if not found then return '{"error":"limited"}'; end if;
  return '{"data":null}';
end;
$$;

revoke all on function simply_private.admit(uuid, text, jsonb) from public, anon, authenticated, service_role;

create or replace function public.simply_rpc(
  p_op text, p_session text, p_snapshot text, p_request text, p_input jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  hash_pattern constant text := '^[0-9a-f]{64}$';
  client simply_private.simply_sessions%rowtype;
  space simply_private.simply_spaces%rowtype;
  policy simply_private.simply_policies%rowtype;
  receipt simply_private.simply_events%rowtype;
  target_id uuid;
  target_expiry timestamptz;
  event_seq bigint;
  audit jsonb := p_input -> 'event';
  file_body jsonb := p_input -> 'record';
  settings jsonb := p_input -> 'policy';
  review jsonb := p_input -> 'review';
  item jsonb := p_input -> 'action';
  stored_item jsonb;
  next_status text;
  next_version integer;
  measurement jsonb := p_input -> 'usage';
begin
  if coalesce(p_session, '') !~ hash_pattern or coalesce(p_request, '') !~ hash_pattern
     or coalesce(btrim(p_snapshot), '') = '' or jsonb_typeof(p_input) is distinct from 'object' then
    return '{"error":"invalid"}';
  end if;

  if p_op = 'open' then
    insert into simply_private.simply_spaces (snapshot_id) values (p_snapshot) returning * into space;
    insert into simply_private.simply_sessions (token_hash, space_id, expires_at)
    values (p_session, space.id, space.expires_at);
    insert into simply_private.simply_policies (space_id) values (space.id);
    return simply_private.workspace(space.id);
  end if;

  -- Lock-free path for read-only polling and session checks.
  if p_op = 'read' then
    select * into client from simply_private.simply_sessions where token_hash = p_session;
    if not found then return '{"error":"expired"}'; end if;
    select * into space from simply_private.simply_spaces
      where id = client.space_id and snapshot_id = p_snapshot;
    if not found or client.expires_at <= clock_timestamp() or space.expires_at <= clock_timestamp() then
      return '{"error":"expired"}';
    end if;
    return simply_private.workspace(space.id);
  end if;

  -- Lock in a fixed order for mutations, quota grants and pairing.
  select * into client from simply_private.simply_sessions where token_hash = p_session for update;
  if not found then return '{"error":"expired"}'; end if;
  select * into space from simply_private.simply_spaces
    where id = client.space_id and snapshot_id = p_snapshot for no key update;
  if not found or client.expires_at <= clock_timestamp() or space.expires_at <= clock_timestamp() then
    return '{"error":"expired"}';
  end if;

  if p_op = 'quota' then
    return simply_private.admit(space.id, p_request, p_input);
  elsif p_op = 'usage' then
    if measurement ->> 'origin' = 'client' and not exists (
      select 1 from simply_private.simply_quota q
      where q.space_id = space.id and q.resource = 'voice' and q.request_id::text = measurement ->> 'id'
    ) then return '{"error":"invalid"}'; end if;
    insert into simply_private.simply_usage (space_id, request_hash, measurement)
    values (space.id, p_request, measurement) on conflict do nothing;
    return '{"data":null}';
  elsif p_op in ('pair_create', 'pair_redeem') then
    if client.pair_window is null or client.pair_window <= clock_timestamp() - interval '1 minute' then
      client.pair_window := clock_timestamp();
      client.pair_attempts := 0;
    end if;
    if client.pair_attempts >= 8 then return '{"error":"limited"}'; end if;
    update simply_private.simply_sessions
      set pair_attempts = client.pair_attempts + 1, pair_window = client.pair_window
      where token_hash = p_session;
    if coalesce(p_input ->> 'codeHash', '') !~ hash_pattern then return '{"error":"invalid"}'; end if;
    if p_op = 'pair_create' then
      insert into simply_private.simply_pairs (code_hash, space_id, request_hash, expires_at)
      values (p_input ->> 'codeHash', space.id, p_request, least(clock_timestamp() + interval '2 minutes', space.expires_at))
      on conflict do nothing;
      if not found then return '{"error":"conflict"}'; end if;
      return '{"data":null}';
    end if;
    if coalesce(p_input ->> 'nextSession', '') !~ hash_pattern then return '{"error":"invalid"}'; end if;
    update simply_private.simply_pairs p set consumed_at = clock_timestamp()
      from simply_private.simply_spaces target
      where p.code_hash = p_input ->> 'codeHash' and p.consumed_at is null
        and p.expires_at > clock_timestamp() and target.id = p.space_id and target.id <> space.id
        and target.snapshot_id = p_snapshot and target.expires_at > clock_timestamp()
      returning target.id, target.expires_at into target_id, target_expiry;
    if not found then return '{"error":"invalid"}'; end if;
    insert into simply_private.simply_sessions (token_hash, space_id, expires_at)
    values (p_input ->> 'nextSession', target_id, target_expiry);
    update simply_private.simply_sessions set expires_at = clock_timestamp() where token_hash = p_session;
    return '{"data":null}';
  end if;

  if p_op is null or p_op not in ('confirm', 'policy', 'review')
     or coalesce(p_input ->> 'digest', '') !~ hash_pattern then return '{"error":"invalid"}'; end if;
  select * into receipt from simply_private.simply_events
    where space_id = space.id and request_hash = p_request;
  if found then
    if receipt.event_type <> p_op or receipt.digest <> p_input ->> 'digest' then
      return '{"error":"conflict"}';
    end if;
    if p_op = 'confirm' then
      select simply_private.case_file(c) into file_body from simply_private.simply_cases c
        where c.space_id = space.id and c.id = receipt.event ->> 'caseId';
      return jsonb_build_object('data', jsonb_build_object('record', file_body, 'event', receipt.event));
    end if;
    return simply_private.workspace(space.id);
  end if;

  select * into strict policy from simply_private.simply_policies
    where space_id = space.id order by version desc limit 1;
  if p_op = 'confirm' then
    if p_input -> 'policyVersion' is distinct from to_jsonb(policy.version) then
      return '{"error":"conflict"}';
    end if;
    if audit ->> 'caseId' is distinct from file_body ->> 'id'
       or jsonb_typeof(file_body -> 'actions') is distinct from 'array' then
      return '{"error":"invalid"}';
    end if;
    insert into simply_private.simply_cases (space_id, body) values (space.id, file_body - 'actions');
    insert into simply_private.simply_actions (space_id, case_id, ordinal, proposal, status, policy_version)
    select space.id, file_body ->> 'id', a.pos, a.proposal, a.proposal ->> 'status', policy.version
      from jsonb_array_elements(file_body -> 'actions') with ordinality as a(proposal, pos);
  elsif p_op = 'policy' then
    if settings -> 'version' is distinct from to_jsonb(policy.version) then return '{"error":"conflict"}'; end if;
    insert into simply_private.simply_policies (space_id, version, mode, auto_cents, finance_cents, quote_cents)
    values (space.id, policy.version + 1, settings ->> 'mode', (settings ->> 'autoCents')::bigint,
            (settings ->> 'financeCents')::bigint, (settings ->> 'quoteCents')::bigint)
    returning * into policy;
  else
    if review -> 'policyVersion' is distinct from to_jsonb(policy.version)
       or review -> 'expectedVersion' is distinct from item -> 'version' then
      return '{"error":"conflict"}';
    end if;
    if review ->> 'actionId' is distinct from item ->> 'id'
       or audit ->> 'actionId' is distinct from item ->> 'id'
       or audit ->> 'caseId' is distinct from item ->> 'caseId'
       or audit ->> 'decision' is distinct from review ->> 'decision'
       or jsonb_typeof(p_input -> 'apply') is distinct from 'boolean' then
      return '{"error":"invalid"}';
    end if;
    select simply_private.current_action(a) into stored_item from simply_private.simply_actions a
      where a.space_id = space.id and a.id = item ->> 'id' for update;
    if (stored_item is null and item -> 'version' is distinct from '1'::jsonb)
       or (stored_item is not null and stored_item <> item)
       or item ->> 'status' in ('approved', 'rejected', 'applied_internal') then
      return '{"error":"conflict"}';
    end if;
    if item ->> 'status' = 'blocked' and review ->> 'decision' = 'approve' then
      return '{"error":"blocked"}';
    end if;
    if p_input -> 'apply' = 'true'::jsonb and (
      review ->> 'decision' = 'approve' and policy.mode = 'live_internal'
      and item ->> 'queue' = 'collections' and item ->> 'kind' = 'reminder'
      and item ->> 'caseId' = item ->> 'id' and item ->> 'basis' = 'TTC'
      and (item ->> 'amountCents')::bigint > 0 and (item ->> 'amountCents')::bigint < policy.auto_cents
    ) is not true then return '{"error":"blocked"}'; end if;
    next_status := case review ->> 'decision'
      when 'approve' then case when p_input -> 'apply' = 'true'::jsonb then 'applied_internal' else 'approved' end
      when 'reject' then 'rejected'
      when 'hold' then 'blocked'
    end;
    next_version := (item ->> 'version')::integer + 1;
    if stored_item is null then
      insert into simply_private.simply_actions (space_id, proposal, status, version, policy_version)
      values (space.id, item, next_status, next_version, policy.version);
    else
      update simply_private.simply_actions set status = next_status, version = next_version, policy_version = policy.version
        where space_id = space.id and id = item ->> 'id';
    end if;
  end if;

  select coalesce(max(seq), 0) + 1 into event_seq from simply_private.simply_events where space_id = space.id;
  insert into simply_private.simply_events (space_id, seq, request_hash, digest, event_type, event, policy_version)
  values (space.id, event_seq, p_request, p_input ->> 'digest', p_op, audit, policy.version);
  if p_op = 'review' then
    insert into simply_private.simply_decisions
      (space_id, action_id, version, event_seq, decision, reason, previous_status, next_status)
    values (space.id, item ->> 'id', next_version, event_seq, review ->> 'decision', review ->> 'reason',
            item ->> 'status', next_status);
    if next_status = 'applied_internal' then
      insert into simply_private.simply_tasks (space_id, action_id, version)
      values (space.id, item ->> 'id', next_version);
    end if;
  elsif p_op = 'confirm' then
    return jsonb_build_object('data', jsonb_build_object('record', file_body, 'event', audit));
  end if;
  return simply_private.workspace(space.id);
exception
  when unique_violation then return '{"error":"conflict"}';
  when data_exception or integrity_constraint_violation then return '{"error":"invalid"}';
end;
$$;

revoke all on function public.simply_rpc(text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.simply_rpc(text, text, text, text, jsonb) to service_role;

commit;
