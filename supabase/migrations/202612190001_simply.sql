-- Only the server-side RPC is exposed. No snapshot, media or raw token is stored.
begin;

create schema simply_private;
revoke all on schema simply_private from public, anon, authenticated, service_role;

create table simply_private.simply_spaces (
  id uuid primary key default gen_random_uuid(),
  snapshot_id text not null,
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null default clock_timestamp() + interval '8 hours'
);

create table simply_private.simply_sessions (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  space_id uuid not null references simply_private.simply_spaces,
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  pair_window timestamptz,
  pair_attempts integer not null default 0
);

create table simply_private.simply_pairs (
  code_hash text primary key check (code_hash ~ '^[0-9a-f]{64}$'),
  space_id uuid not null references simply_private.simply_spaces,
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  request_hash text not null,
  unique (space_id, request_hash)
);

create table simply_private.simply_policies (
  space_id uuid not null references simply_private.simply_spaces,
  version integer not null default 1 check (version > 0),
  mode text not null default 'shadow' check (mode in ('shadow', 'live_internal')),
  auto_cents bigint not null default 50000 check (auto_cents between 0 and 50000),
  finance_cents bigint not null default 200000 check (finance_cents between 50000 and 200000),
  quote_cents bigint not null default 2000000 check (quote_cents between 0 and 2000000),
  created_at timestamptz not null default clock_timestamp(),
  primary key (space_id, version)
);

create table simply_private.simply_cases (
  space_id uuid not null references simply_private.simply_spaces,
  id text generated always as (body ->> 'id') stored,
  body jsonb not null check (
    body ?& array['id', 'jobId', 'note', 'facts', 'createdAt']
    and body ->> 'jobId' ~ '^PLAN-2026-[0-9]{4}$'
    and jsonb_typeof(body -> 'note') = 'string' and length(body ->> 'note') <= 2000
    and jsonb_typeof(body -> 'facts') = 'object'
  ),
  created_at timestamptz not null default clock_timestamp(),
  primary key (space_id, id)
);

-- Keep the immutable proposal once, in its original position in the case.
-- A snapshot candidate has no field case and is materialized on first review.
create table simply_private.simply_actions (
  space_id uuid not null references simply_private.simply_spaces,
  id text generated always as (proposal ->> 'id') stored,
  case_id text,
  ordinal integer,
  proposal jsonb not null check (
    proposal ?& array['id', 'caseId', 'queue', 'kind', 'title', 'status', 'amountCents',
                      'basis', 'reasons', 'evidence', 'version']
    and proposal ->> 'queue' in ('field', 'contracts', 'collections', 'parts')
    and proposal ->> 'status' in ('draft', 'pending', 'blocked')
    and proposal -> 'version' = '1'::jsonb
    and jsonb_typeof(proposal -> 'reasons') = 'array'
    and jsonb_typeof(proposal -> 'evidence') = 'array'
    and jsonb_typeof(proposal -> 'amountCents') in ('number', 'null')
    and (proposal ->> 'basis' is null or proposal ->> 'basis' in ('HT', 'TTC'))
  ),
  amount_cents bigint generated always as ((proposal ->> 'amountCents')::bigint) stored,
  status text not null check (status in ('draft', 'pending', 'blocked', 'approved', 'rejected', 'applied_internal')),
  version integer not null default 1 check (version > 0),
  policy_version integer not null,
  primary key (space_id, id),
  foreign key (space_id, case_id) references simply_private.simply_cases,
  foreign key (space_id, policy_version) references simply_private.simply_policies,
  check ((case_id is null) = (ordinal is null)),
  check (proposal ->> 'caseId' is not distinct from coalesce(case_id, id)),
  unique (space_id, case_id, ordinal)
);

-- The append-only event also serves as the idempotency receipt. Only the digest
-- of the validated input is compared: regenerated event IDs and dates may differ.
create table simply_private.simply_events (
  space_id uuid not null references simply_private.simply_spaces,
  seq bigint not null,
  request_hash text not null,
  digest text not null,
  event_type text not null check (event_type in ('confirm', 'policy', 'review')),
  event_id text generated always as (event ->> 'id') stored not null,
  event jsonb not null check (
    event ?& array['id', 'caseId', 'at', 'role', 'label', 'reason', 'sources']
    and jsonb_typeof(event -> 'sources') = 'array'
  ),
  policy_version integer not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key (space_id, seq),
  unique (space_id, request_hash),
  unique (space_id, event_id),
  foreign key (space_id, policy_version) references simply_private.simply_policies
);

create table simply_private.simply_decisions (
  space_id uuid not null,
  action_id text not null,
  version integer not null,
  event_seq bigint not null,
  decision text not null check (decision in ('approve', 'reject', 'hold')),
  reason text not null check (length(btrim(reason)) between 1 and 500),
  previous_status text not null,
  next_status text not null,
  primary key (space_id, action_id, version),
  foreign key (space_id, action_id) references simply_private.simply_actions,
  foreign key (space_id, event_seq) references simply_private.simply_events
);

create table simply_private.simply_tasks (
  space_id uuid not null,
  action_id text not null,
  version integer not null,
  kind text not null default 'reminder',
  status text not null default 'pending',
  created_at timestamptz not null default clock_timestamp(),
  primary key (space_id, action_id),
  foreign key (space_id, action_id, version) references simply_private.simply_decisions
);

create table simply_private.simply_quota (
  space_id uuid not null references simply_private.simply_spaces,
  resource text not null check (resource in ('voice', 'transcribe', 'extract')),
  visitor_hash text not null,
  request_hash text not null,
  request_id uuid not null,
  created_at timestamptz not null,
  primary key (space_id, resource, request_hash),
  unique (space_id, request_id)
);
create index simply_quota_window on simply_private.simply_quota (resource, created_at);

create table simply_private.simply_usage (
  space_id uuid not null references simply_private.simply_spaces,
  id text generated always as (measurement ->> 'id') stored,
  request_hash text not null,
  measurement jsonb not null check (
    measurement ?& array['id', 'provider', 'model', 'inputTokens', 'outputTokens', 'seconds', 'costUsd', 'origin']
    and measurement ->> 'origin' in ('server', 'client')
    and jsonb_typeof(measurement -> 'inputTokens') in ('number', 'null')
    and jsonb_typeof(measurement -> 'outputTokens') in ('number', 'null')
    and jsonb_typeof(measurement -> 'seconds') in ('number', 'null')
    and jsonb_typeof(measurement -> 'costUsd') in ('number', 'null')
  ),
  created_at timestamptz not null default clock_timestamp(),
  primary key (space_id, id)
);

alter table simply_private.simply_spaces enable row level security;
alter table simply_private.simply_sessions enable row level security;
alter table simply_private.simply_pairs enable row level security;
alter table simply_private.simply_policies enable row level security;
alter table simply_private.simply_cases enable row level security;
alter table simply_private.simply_actions enable row level security;
alter table simply_private.simply_events enable row level security;
alter table simply_private.simply_decisions enable row level security;
alter table simply_private.simply_tasks enable row level security;
alter table simply_private.simply_quota enable row level security;
alter table simply_private.simply_usage enable row level security;
revoke all on all tables in schema simply_private from public, anon, authenticated, service_role;

create function simply_private.case_file(c simply_private.simply_cases)
returns jsonb language sql stable set search_path = '' as $$
  select c.body || jsonb_build_object('actions', coalesce((
    select jsonb_agg(a.proposal order by a.ordinal)
    from simply_private.simply_actions a where a.space_id = c.space_id and a.case_id = c.id
  ), '[]'::jsonb));
$$;

create function simply_private.current_action(a simply_private.simply_actions)
returns jsonb language sql immutable set search_path = '' as $$
  select a.proposal || jsonb_build_object('status', a.status, 'version', a.version);
$$;

create function simply_private.workspace(s uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('data', jsonb_build_object(
    'cases', coalesce((select jsonb_agg(simply_private.case_file(c) order by c.created_at desc, c.id)
                       from simply_private.simply_cases c where c.space_id = s), '[]'::jsonb),
    'actions', coalesce((select jsonb_agg(simply_private.current_action(a) order by a.id)
                         from simply_private.simply_actions a where a.space_id = s), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(e.event order by e.seq desc)
                        from simply_private.simply_events e where e.space_id = s), '[]'::jsonb),
    'usage', coalesce((select jsonb_agg(u.measurement order by u.created_at desc, u.id)
                       from simply_private.simply_usage u where u.space_id = s), '[]'::jsonb),
    'policy', jsonb_build_object('version', p.version, 'mode', p.mode, 'autoCents', p.auto_cents,
                                 'financeCents', p.finance_cents, 'quoteCents', p.quote_cents)
  ))
  from simply_private.simply_policies p where p.space_id = s order by p.version desc limit 1;
$$;

create function simply_private.admit(s uuid, request_hash text, payload jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  resource_name text := payload ->> 'resource';
  visitor text := payload ->> 'visitor';
  limits record;
  admitted_at timestamptz;
  total integer;
  personal integer;
begin
  select * into limits from (values
    ('voice', 1, 2, 12), ('transcribe', 2, 4, 24), ('extract', 3, 8, 60)
  ) as cap(resource, lock_id, per_visitor, overall) where cap.resource = resource_name;
  if not found or coalesce(visitor, '') !~ '^[0-9a-f]{64}$' then
    return '{"error":"invalid"}';
  end if;

  -- A space lock alone cannot serialize concurrent visitors in different spaces.
  perform pg_advisory_xact_lock(20261219, limits.lock_id);
  admitted_at := clock_timestamp();
  select count(*), count(*) filter (where q.visitor_hash = visitor) into total, personal
    from simply_private.simply_quota q
    where q.resource = resource_name and q.created_at > admitted_at - interval '1 minute';
  if total >= limits.overall or personal >= limits.per_visitor then
    return '{"error":"limited"}';
  end if;

  -- Age out of the sliding window, not out of the idempotency index.
  insert into simply_private.simply_quota (space_id, resource, visitor_hash, request_hash, request_id, created_at)
  values (s, resource_name, visitor, request_hash, (payload ->> 'requestId')::uuid, admitted_at)
  on conflict do nothing;
  if not found then return '{"error":"limited"}'; end if;
  return '{"data":null}';
end;
$$;

revoke all on all functions in schema simply_private from public, anon, authenticated, service_role;

create function public.simply_rpc(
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

  -- Lock in a fixed order. A session cannot move during a request, and paired
  -- clients serialize policy checks, receipts, action versions and event order.
  select * into client from simply_private.simply_sessions where token_hash = p_session for update;
  if not found then return '{"error":"expired"}'; end if;
  select * into space from simply_private.simply_spaces
    where id = client.space_id and snapshot_id = p_snapshot for no key update;
  if not found or client.expires_at <= clock_timestamp() or space.expires_at <= clock_timestamp() then
    return '{"error":"expired"}';
  end if;

  if p_op = 'read' then
    return simply_private.workspace(space.id);
  elsif p_op = 'quota' then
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
    -- Count failures too; a rejected attempt returns normally so the counter commits.
    if client.pair_window is null or client.pair_window <= clock_timestamp() - interval '1 minute' then
      client.pair_window := clock_timestamp();
      client.pair_attempts := 0;
    end if;
    if client.pair_attempts >= 5 then return '{"error":"limited"}'; end if;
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
    -- Due date, identity, disputes and evidence are checked on the immutable
    -- snapshot by the server. Never trust an apply flag to raise these caps.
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
  -- A late constraint failure rolls back the whole RPC, including the receipt.
  when unique_violation then return '{"error":"conflict"}';
  when data_exception or integrity_constraint_violation then return '{"error":"invalid"}';
end;
$$;

revoke all on function public.simply_rpc(text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.simply_rpc(text, text, text, text, jsonb) to service_role;
commit;
