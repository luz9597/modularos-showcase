#!/usr/bin/env python3
"""Mutation check: disable one guard at a time and require the pgTAP suite to fail.

A guard whose removal leaves the suite green is either untested or redundant.
Restores the database with `supabase db reset` after each mutation.
"""
import os, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB = os.environ.get("DB_URL", "postgresql://postgres:postgres@127.0.0.1:24522/postgres")


def psql(sql):
    return subprocess.run(["psql", DB, "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-c", sql],
                          capture_output=True, text=True, check=True).stdout


def patch_function(signature, old, new):
    """Rewrites a function body; fails loudly if the text to change is not there."""
    src = psql(f"select pg_get_functiondef('{signature}'::regprocedure)")
    if old not in src:
        raise SystemExit(f"mutation text not found in {signature}: {old[:60]!r}")
    return src.replace(old, new, 1)


MUTATIONS = [
    ("tenants readable by everyone",
     lambda: "drop policy tenants_select_member on public.tenants;"
             "create policy m on public.tenants for select to authenticated using (true);"),
    ("routing events visible sandbox-wide (the leak fixed on day 1)",
     lambda: "drop policy routing_events_select_member on public.routing_events;"
             "create policy m on public.routing_events for select to authenticated "
             "using (sandbox_id = (select app.current_sandbox()));"),
    ("no composite FK from conversations to contacts",
     lambda: "alter table public.conversations drop constraint conversations_tenant_id_contact_id_fkey;"),
    ("unknown destination falls back to any channel",
     lambda: patch_function("app.ingest_inbound(uuid,text,jsonb)",
                            "where c.sandbox_id = p_sandbox_id and c.phone_number_id = v_phone;",
                            "where c.sandbox_id = p_sandbox_id and (c.phone_number_id = v_phone or true) limit 1;")),
    ("no dedup key on provider message id",
     lambda: "alter table public.messages drop constraint messages_channel_id_provider_message_id_key;"
             "create unique index m on public.messages (channel_id, provider_message_id, id);"),
    ("rejected slots not filtered from candidates",
     lambda: patch_function("app.eligible_slots(public.booking_requests)",
                            "where r.booking_request_id = p_request.id and r.slot_id = s.id)",
                            "where false)")),
    ("apply_decision skips the rejected-slot check",
     lambda: patch_function("public.booking_apply_decision(uuid,integer,integer,text,text,jsonb,jsonb)",
                            "if exists (select 1 from public.booking_rejections r\n                 where r.booking_request_id = v_req.id and r.slot_id = v_slot.id) then",
                            "if false then")),
    ("apply_decision skips the tenant check on slot codes",
     lambda: patch_function("public.booking_apply_decision(uuid,integer,integer,text,text,jsonb,jsonb)",
                            "where tenant_id = v_req.tenant_id and code = v_code for share;",
                            "where code = v_code limit 1 for share;")),
    ("apply_decision skips the state version check",
     lambda: patch_function("public.booking_apply_decision(uuid,integer,integer,text,text,jsonb,jsonb)",
                            "if v_req.state_version <> p_expected_version or",
                            "if false and")),
    ("offer trigger removed",
     lambda: "drop trigger booking_offers_respect_rejections on public.booking_offers;"),
    ("claim does not re-check rejections",
     lambda: patch_function("public.claim_outbound(uuid)",
                            "if exists (select 1 from public.booking_rejections r\n               where r.booking_request_id = v_offer.booking_request_id and r.slot_id = v_offer.slot_id) then",
                            "if false then")),
    ("claim does not re-check slot availability",
     lambda: patch_function("public.claim_outbound(uuid)",
                            "elsif v_slot.status <> 'open' or v_slot.starts_at <= now() then",
                            "elsif false then")),
    ("rejections not append-only",
     lambda: "drop trigger booking_rejections_append_only on public.booking_rejections;"),
    ("question versions editable",
     lambda: "drop trigger question_versions_immutable on public.question_versions;"),
    ("interview bindings editable",
     lambda: "drop trigger interview_questions_immutable on public.interview_questions;"),
    ("questions can be bound to an interview later",
     lambda: patch_function("app.bind_only_at_start()",
                            "and i.created_xact = pg_catalog.pg_current_xact_id()) then",
                            ") then")),
    ("completed interviews can reopen",
     lambda: "drop trigger interviews_transition on public.interviews;"),
    ("answers editable after completion",
     lambda: "drop trigger interview_answers_locked_after_completion on public.interview_answers;"),
    ("gallery limit and expiry trigger removed",
     lambda: "drop trigger gallery_selections_guard on public.gallery_selections;"),
    ("confirmed gallery selection can change",
     lambda: patch_function("public.gallery_select(text,uuid,boolean)",
                            "if v_g.status <> 'active' then", "if false then")),
    ("expired gallery links keep working",
     lambda: patch_function("app.gallery_for_token(text,boolean)",
                            "if v_gallery.id is null or v_gallery.expires_at <= now() then",
                            "if v_gallery.id is null then")),
    ("staff can read token hashes",
     lambda: "grant select on public.galleries to authenticated;"),
    ("model text could become the outbound body",
     lambda: patch_function("app.queue_outbound(public.booking_requests,text,public.slots,uuid,boolean)",
                            "app.render(p_request.tenant_id, p_template, p_slot),",
                            "app.render(p_request.tenant_id, p_template, p_slot) || ' Free upgrade if you book now!',")),
    ("recruitment writes not rate limited",
     lambda: patch_function("app.assert_writer(uuid)",
                            "perform app.hit_rate_limit('recruitment:' || p_tenant_id, 60, interval '1 minute');", "")),
    ("no cap on questions per business",
     lambda: "drop trigger questions_row_cap on public.questions;"),
    ("onboarding stores the caller's definition unchecked",
     lambda: patch_function("public.onboard_tenant(jsonb)",
                            "v_def := app.clean_business_definition(p_def);", "v_def := p_def;")),
    ("onboarding touches existing businesses",
     lambda: patch_function("public.onboard_tenant(jsonb)",
                            "v_tenant_id := app.create_tenant(v_sandbox, v_uid, v_def);",
                            "v_tenant_id := app.create_tenant(v_sandbox, v_uid, v_def); "
                            "update public.tenant_capabilities set config = config || '{\"onboarded\": true}' "
                            "where tenant_id in (select id from public.tenants where sandbox_id = v_sandbox);")),
    ("onboarding not capped per sandbox",
     lambda: patch_function("public.onboard_tenant(jsonb)",
                            "if v_count >= jsonb_array_length(app.demo_business_definitions()) + 3 then",
                            "if false then")),
    ("live model budget not enforced",
     lambda: patch_function("public.claim_live_ai_call(uuid)",
                            "perform app.hit_rate_limit('live-ai:' || v_sandbox, 20, interval '1 day');", "")),
]


def reset():
    subprocess.run(["npx", "--yes", "supabase@3.5.0", "db", "reset"], cwd=ROOT, capture_output=True, check=True)


def main():
    # Optional filter: substrings of mutation names, e.g. `mutate.py "rate limit" cap`.
    selected = [m for m in MUTATIONS if not sys.argv[1:] or any(a in m[0] for a in sys.argv[1:])]
    survived = []
    for name, make in selected:
        psql(make())
        res = subprocess.run([os.path.join(ROOT, "scripts/test-db.sh")], cwd=ROOT, capture_output=True, text=True)
        killed = res.returncode != 0
        failing = [l for l in res.stdout.splitlines() if l.startswith("not ok") or "ERROR" in l][:2]
        print(f"{'KILLED ' if killed else 'SURVIVED'} {name}")
        for l in failing:
            print(f"         {l}")
        if not killed:
            survived.append(name)
        reset()
    print(f"\n{len(selected) - len(survived)}/{len(selected)} mutations caught")
    sys.exit(1 if survived else 0)


if __name__ == "__main__":
    main()
