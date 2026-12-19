-- Run as the migration owner on an idle test database after the migration.
-- No extensions or persistent fixtures; all changes, including helpers, roll back.
begin;
set local plpgsql.check_asserts = on;

create function pg_temp.nonce() returns text language sql volatile as $$
  select encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'hex');
$$;

create function pg_temp.rpc(op text, token text, request_key text, payload jsonb default '{}', snapshot text default 'test-v1')
returns jsonb language sql volatile as $$
  select public.simply_rpc(op, token, snapshot, encode(sha256(convert_to(request_key, 'UTF8')), 'hex'), payload);
$$;

do $$
declare
  signature text := 'public.simply_rpc(text,text,text,text,jsonb)';
  owner_token text := pg_temp.nonce();
  joining text := pg_temp.nonce();
  rotated text := pg_temp.nonce();
  stranger text := pg_temp.nonce();
  other_snapshot text := pg_temp.nonce();
  code text := pg_temp.nonce();
  invitation jsonb := jsonb_build_object('codeHash', code);
  redemption jsonb := invitation || jsonb_build_object('nextSession', rotated);
  marker jsonb := '{"usage":{"id":"marker","origin":"server","provider":"test","model":"fixture",
                    "inputTokens":2,"outputTokens":1,"seconds":null,"costUsd":null}}';
  initial jsonb;
  shared_id uuid;
begin
  assert has_function_privilege('service_role', signature, 'EXECUTE');
  assert not has_function_privilege('anon', signature, 'EXECUTE');
  assert not has_function_privilege('authenticated', signature, 'EXECUTE');
  assert not has_schema_privilege('service_role', 'simply_private', 'USAGE');
  assert not exists (
    select 1 from pg_class where relnamespace = 'simply_private'::regnamespace and relkind = 'r'
      and (not relrowsecurity or has_table_privilege('anon', oid, 'SELECT')
           or has_table_privilege('authenticated', oid, 'INSERT') or has_table_privilege('service_role', oid, 'UPDATE'))
  );
  assert pg_temp.rpc('open', 'not-a-hash', 'open') = '{"error":"invalid"}';
  initial := pg_temp.rpc('open', owner_token, 'open');
  assert initial = '{"data":{"cases":[],"events":[],"actions":[],"usage":[],"policy":{
    "version":1,"mode":"shadow","autoCents":50000,"financeCents":200000,"quoteCents":2000000}}}';
  assert pg_temp.rpc('open', owner_token, 'open') = '{"error":"conflict"}';
  assert pg_temp.rpc('read', owner_token, 'read', '{}', 'test-v2') = '{"error":"expired"}';
  assert pg_temp.rpc('read', joining, 'read') = '{"error":"expired"}';
  assert pg_temp.rpc('open', joining, 'open') = initial;
  assert pg_temp.rpc('open', stranger, 'open') = initial;
  assert pg_temp.rpc('open', other_snapshot, 'open', '{}', 'test-v2') = initial;
  select space_id into strict shared_id from simply_private.simply_sessions where token_hash = owner_token;
  assert (select expires_at - created_at between interval '7 hours 59 minutes' and interval '8 hours 1 minute'
          from simply_private.simply_spaces where id = shared_id);
  assert pg_temp.rpc('usage', owner_token, 'marker', marker) = '{"data":null}';
  assert pg_temp.rpc('usage', owner_token, 'new-key', marker) = '{"data":null}';
  assert pg_temp.rpc('read', owner_token, 'read') #> '{data,usage}' = jsonb_build_array(marker -> 'usage');
  assert pg_temp.rpc('read', joining, 'read') = initial;

  assert pg_temp.rpc('pair_create', owner_token, 'issue', invitation) = '{"data":null}';
  assert pg_temp.rpc('pair_create', owner_token, 'issue', jsonb_build_object('codeHash', pg_temp.nonce()))
    = '{"error":"conflict"}', 'A retry must not issue a second code';
  assert (select expires_at - created_at between interval '119 seconds' and interval '121 seconds'
          from simply_private.simply_pairs where code_hash = code);
  assert pg_temp.rpc('pair_redeem', other_snapshot, 'wrong', redemption, 'test-v2') = '{"error":"invalid"}';
  assert pg_temp.rpc('pair_redeem', owner_token, 'self', redemption) = '{"error":"invalid"}';
  assert pg_temp.rpc('pair_redeem', joining, 'collision', invitation || jsonb_build_object('nextSession', stranger))
    = '{"error":"conflict"}', 'A duplicate session must roll back code consumption';
  assert pg_temp.rpc('read', joining, 'read') = initial;
  assert pg_temp.rpc('pair_redeem', joining, 'join', redemption) = '{"data":null}';
  assert pg_temp.rpc('read', joining, 'read') = '{"error":"expired"}';
  assert pg_temp.rpc('read', rotated, 'read') = pg_temp.rpc('read', owner_token, 'read');
  assert pg_temp.rpc('pair_redeem', stranger, 'reuse', invitation || jsonb_build_object('nextSession', pg_temp.nonce()))
    = '{"error":"invalid"}';
  assert pg_temp.rpc('read', stranger, 'read') = initial;

  code := pg_temp.nonce();
  invitation := jsonb_build_object('codeHash', code);
  assert pg_temp.rpc('pair_create', owner_token, 'second', invitation) = '{"data":null}';
  update simply_private.simply_pairs set expires_at = clock_timestamp() where code_hash = code;
  redemption := invitation || jsonb_build_object('nextSession', pg_temp.nonce());
  for i in 2..5 loop
    assert pg_temp.rpc('pair_redeem', stranger, i::text, redemption) = '{"error":"invalid"}';
  end loop;
  assert pg_temp.rpc('pair_redeem', stranger, 'sixth', redemption) = '{"error":"limited"}';
  update simply_private.simply_sessions set pair_window = clock_timestamp() - interval '61 seconds' where token_hash = stranger;
  assert pg_temp.rpc('pair_redeem', stranger, 'reset', redemption) = '{"error":"invalid"}';
  update simply_private.simply_spaces set expires_at = clock_timestamp() where id = shared_id;
  assert pg_temp.rpc('read', rotated, 'read') = '{"error":"expired"}';
end;
$$;

create function pg_temp.decision(item jsonb, choice text, policy_version integer, apply_task boolean default false)
returns jsonb language sql volatile as $$
  select jsonb_build_object('digest', pg_temp.nonce(), 'action', item, 'apply', apply_task,
    'review', jsonb_build_object('actionId', item -> 'id', 'expectedVersion', item -> 'version',
      'policyVersion', policy_version, 'decision', choice, 'reason', 'Test decision'),
    'event', jsonb_build_object('id', gen_random_uuid(), 'caseId', item -> 'caseId', 'actionId', item -> 'id',
      'at', '2026-12-19T12:00:00Z', 'role', 'test', 'label', 'Review', 'reason', 'Test decision',
      'sources', '[]'::jsonb, 'decision', choice, 'amountCents', item -> 'amountCents'));
$$;

do $$
declare
  token text := pg_temp.nonce();
  other_token text := pg_temp.nonce();
  sid uuid;
  confirmation jsonb := '{
    "policyVersion":1,
    "record":{"id":"38640400-b59f-4d14-99ab-f84cab78ab31","jobId":"PLAN-2026-0001","note":"Test note",
      "createdAt":"2026-12-19T12:00:00Z",
      "facts":{"intent":"unknown","minutes":null,"chargeGrams":null,"parts":[],"completed":null,
               "leakTestDone":null,"evidence":[]},
      "actions":[{"id":"field-1","caseId":"38640400-b59f-4d14-99ab-f84cab78ab31","kind":"test","queue":"field",
                  "title":"Check","version":1,"status":"pending","amountCents":null,"basis":null,"evidence":[],"reasons":[]}]},
    "event":{"id":"a919ed32-d117-49e9-8d61-0573a0bf89bf","caseId":"38640400-b59f-4d14-99ab-f84cab78ab31",
      "at":"2026-12-19T12:00:00Z","role":"test","label":"Confirm","reason":"Test note","sources":[]}}';
  candidate jsonb := '{"id":"reminder-1","caseId":"reminder-1","kind":"reminder","queue":"collections",
    "title":"Review","status":"pending","version":1,"amountCents":24999,"basis":"TTC","reasons":[],
    "evidence":[{"kind":"observed","sources":[{"table":"fixture","id":"fixture-1"}]}]}';
  settings jsonb := '{"version":1,"mode":"live_internal","autoCents":25000,"financeCents":100000,"quoteCents":900000}';
  change jsonb;
  before_state jsonb;
  confirmed jsonb;
  current_state jsonb;
  item jsonb;
  input jsonb;
  bad jsonb;
  new_id jsonb := to_jsonb(gen_random_uuid());
begin
  assert pg_temp.rpc('open', token, 'open') #>> '{data,policy,mode}' = 'shadow';
  assert pg_temp.rpc('open', other_token, 'open') #>> '{data,policy,mode}' = 'shadow';
  select space_id into strict sid from simply_private.simply_sessions where token_hash = token;
  confirmation := confirmation || jsonb_build_object('digest', pg_temp.nonce());
  confirmed := pg_temp.rpc('confirm', token, 'note', confirmation);
  assert confirmed -> 'data' = confirmation - 'digest' - 'policyVersion';
  assert pg_temp.rpc('confirm', token, 'note', confirmation || jsonb_build_object('digest', pg_temp.nonce()))
    = '{"error":"conflict"}';
  assert pg_temp.rpc('confirm', other_token, 'note', confirmation) = confirmed, 'IDs and keys are space-scoped';
  before_state := pg_temp.rpc('read', token, 'read');
  bad := jsonb_set(jsonb_set(jsonb_set(confirmation, '{event,caseId}', new_id), '{record,id}', new_id),
                   '{record,actions,0,caseId}', new_id);
  bad := jsonb_set(bad, '{event,id}', to_jsonb(gen_random_uuid()));
  assert pg_temp.rpc('confirm', token, 'duplicate-action', bad) = '{"error":"conflict"}';
  assert pg_temp.rpc('read', token, 'read') = before_state, 'No orphan case after an action conflict';
  assert pg_temp.rpc('review', token, 'shadow', pg_temp.decision(candidate, 'approve', 1, true)) = '{"error":"blocked"}';

  change := jsonb_build_object('policy', settings, 'digest', pg_temp.nonce(),
    'event', (confirmation -> 'event') || jsonb_build_object('id', gen_random_uuid(), 'caseId', 'policy'));
  assert pg_temp.rpc('policy', token, 'auto-cap', jsonb_set(change, '{policy,autoCents}', '50001')) = '{"error":"invalid"}';
  assert pg_temp.rpc('policy', token, 'finance-cap', jsonb_set(change, '{policy,financeCents}', '200001')) = '{"error":"invalid"}';
  assert pg_temp.rpc('policy', token, 'quote-cap', jsonb_set(change, '{policy,quoteCents}', '2000001')) = '{"error":"invalid"}';
  assert pg_temp.rpc('read', token, 'read') = before_state;
  current_state := pg_temp.rpc('policy', token, 'change', change);
  assert current_state #> '{data,policy}' = jsonb_set(settings, '{version}', '2');
  assert pg_temp.rpc('policy', token, 'change', change) = current_state;
  assert pg_temp.rpc('policy', token, 'stale', change) = '{"error":"conflict"}';
  assert pg_temp.rpc('confirm', token, 'stale', confirmation) = '{"error":"conflict"}';
  assert pg_temp.rpc('read', other_token, 'read') = before_state;

  item := current_state #> '{data,actions,0}';
  assert pg_temp.rpc('review', token, 'stale', pg_temp.decision(item, 'hold', 1)) = '{"error":"conflict"}';
  assert pg_temp.rpc('review', token, 'changed', pg_temp.decision(item || '{"amountCents":10}', 'approve', 2))
    = '{"error":"conflict"}';
  input := pg_temp.decision(item, 'hold', 2);
  current_state := pg_temp.rpc('review', token, 'hold', input);
  assert current_state #>> '{data,actions,0,status}' = 'blocked';
  assert current_state #>> '{data,actions,0,version}' = '2';
  assert current_state #> '{data,cases,0,actions,0}' = item, 'Original proposals are immutable';
  assert pg_temp.rpc('review', token, 'hold', input) = current_state;
  assert pg_temp.rpc('review', token, 'stale', input) = '{"error":"conflict"}';
  item := current_state #> '{data,actions,0}';
  assert pg_temp.rpc('review', token, 'blocked', pg_temp.decision(item, 'approve', 2)) = '{"error":"blocked"}';
  current_state := pg_temp.rpc('review', token, 'reject', pg_temp.decision(item, 'reject', 2));
  item := current_state #> '{data,actions,0}';
  assert item ->> 'status' = 'rejected' and item ->> 'version' = '3';
  assert pg_temp.rpc('review', token, 'terminal', pg_temp.decision(item, 'hold', 2)) = '{"error":"conflict"}';
  assert pg_temp.rpc('confirm', token, 'note', bad) = confirmed, 'Retry precedes stale checks and uses original IDs';

  foreach bad in array array['{"amountCents":25000}'::jsonb, '{"amountCents":0}', '{"amountCents":null}',
                             '{"basis":"HT"}', '{"queue":"field"}', '{"kind":"other"}'] loop
    assert pg_temp.rpc('review', token, 'ineligible', pg_temp.decision(candidate || bad, 'approve', 2, true))
      = '{"error":"blocked"}';
  end loop;
  input := pg_temp.decision(candidate, 'approve', 2, true);
  assert pg_temp.rpc('review', token, 'duplicate-event', jsonb_set(input, '{event,id}', confirmation #> '{event,id}'))
    = '{"error":"conflict"}';
  assert pg_temp.rpc('read', token, 'read') = current_state, 'A late event conflict must roll back the action';
  current_state := pg_temp.rpc('review', token, 'apply', input);
  assert current_state #>> '{data,actions,1,status}' = 'applied_internal';
  assert current_state #> '{data,events,0}' = input -> 'event';
  assert jsonb_array_length(current_state #> '{data,events}') = 5;
  assert pg_temp.rpc('review', token, 'apply', input) = current_state;
  assert (select count(*) = 1 from simply_private.simply_tasks where space_id = sid);
  assert (select count(*) = 3 from simply_private.simply_decisions where space_id = sid);
  assert pg_temp.rpc('review', other_token, 'approve', pg_temp.decision(confirmation #> '{record,actions,0}', 'approve', 1))
    #>> '{data,actions,0,status}' = 'approved';
end;
$$;

do $$
declare
  token text := pg_temp.nonce();
  peer text := pg_temp.nonce();
  sid uuid;
  cap record;
  visitor text;
  payload jsonb;
  first_request jsonb;
  measurement jsonb;
begin
  assert pg_temp.rpc('open', token, 'open') ? 'data';
  assert pg_temp.rpc('open', peer, 'open') ? 'data';
  select space_id into strict sid from simply_private.simply_sessions where token_hash = token;
  for cap in select * from (values ('voice', 2, 12), ('transcribe', 4, 24), ('extract', 8, 60))
    as caps(resource, personal, overall) loop
    assert not exists (select 1 from simply_private.simply_quota
                       where resource = cap.resource and created_at > clock_timestamp() - interval '1 minute'),
      'Global quota assertions require an idle test database';
    for i in 1..cap.overall loop
      if (i - 1) % cap.personal = 0 then visitor := pg_temp.nonce(); end if;
      payload := jsonb_build_object('resource', cap.resource, 'visitor', visitor, 'requestId', gen_random_uuid());
      assert pg_temp.rpc('quota', token, i::text, payload) = '{"data":null}';
      if i = 1 then
        first_request := payload;
        assert pg_temp.rpc('quota', token, '1', jsonb_set(payload, '{requestId}', to_jsonb(gen_random_uuid())))
          = '{"error":"limited"}', 'A new server request ID cannot replay an idempotency key';
      elsif i = cap.personal then
        assert pg_temp.rpc('quota', peer, 'personal', jsonb_set(payload, '{requestId}', to_jsonb(gen_random_uuid())))
          = '{"error":"limited"}', 'Visitor limits span workspaces';
      end if;
    end loop;
    payload := jsonb_build_object('resource', cap.resource, 'visitor', pg_temp.nonce(), 'requestId', gen_random_uuid());
    assert pg_temp.rpc('quota', peer, 'global', payload) = '{"error":"limited"}';
    update simply_private.simply_quota set created_at = clock_timestamp() - interval '61 seconds'
      where space_id = sid and resource = cap.resource;
    assert pg_temp.rpc('quota', token, '1', payload) = '{"error":"limited"}', 'Expired keys stay spent';
    assert pg_temp.rpc('quota', token, 'after-window', payload) = '{"data":null}';

    measurement := jsonb_build_object('usage', jsonb_build_object('id', first_request -> 'requestId',
      'provider', 'test', 'model', 'fixture', 'inputTokens', null, 'outputTokens', null,
      'costUsd', null, 'seconds', 1, 'origin', 'client'));
    assert pg_temp.rpc('usage', peer, 'foreign', measurement) = '{"error":"invalid"}';
    if cap.resource = 'voice' then
      assert pg_temp.rpc('usage', token, 'usage', measurement) = '{"data":null}';
      assert pg_temp.rpc('usage', token, 'retry', jsonb_set(measurement, '{usage,seconds}', '100')) = '{"data":null}';
      assert pg_temp.rpc('read', token, 'read') #> '{data,usage}' = jsonb_build_array(measurement -> 'usage');
    else
      assert pg_temp.rpc('usage', token, 'invalid', measurement) = '{"error":"invalid"}';
    end if;
  end loop;
end;
$$;

rollback;
