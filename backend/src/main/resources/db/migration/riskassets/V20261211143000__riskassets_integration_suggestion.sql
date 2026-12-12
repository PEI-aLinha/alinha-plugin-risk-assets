-- Assets and risks proposed from provider evidence (alinha#11/17). Never created on their own: a person accepts or
-- dismisses each one. dedupe_key makes the daily collection propose each thing once, even after it was dismissed.
create table riskassets.integration_suggestion (
    id                 uuid primary key,
    tenant_id          uuid        not null,
    version            bigint      not null,
    kind               text        not null check (kind in ('ASSET', 'RISK')),
    status             text        not null check (status in ('PROPOSED', 'ACCEPTED', 'DISMISSED')),
    dedupe_key         text        not null check (char_length(dedupe_key) between 1 and 400),
    -- A RISK suggestion points at the dedupe_key of the ASSET suggestion it is about.
    asset_key          text        check (char_length(asset_key) <= 400),
    source_provider    text        not null check (char_length(source_provider) between 1 and 80),
    source_evidence_id uuid        not null,
    title              text        not null check (char_length(title) between 1 and 200),
    detail             text        check (char_length(detail) <= 1000),
    asset_type         text        check (asset_type in ('SERVER','NETWORK','APPLICATION','DATABASE','EQUIPMENT','CLOUD_SERVICE','STORAGE','OT_SYSTEM','OTHER')),
    threat             text        check (char_length(threat) <= 500),
    vulnerability      text        check (char_length(vulnerability) <= 500),
    likelihood         int         check (likelihood between 1 and 5),
    impact             int         check (impact between 1 and 5),
    -- The asset or risk an accepted suggestion created.
    result_id          uuid,
    created_at         timestamptz not null,
    decided_at         timestamptz,
    constraint integration_suggestion_dedupe_uq unique (tenant_id, dedupe_key)
);
create index integration_suggestion_status_idx on riskassets.integration_suggestion (tenant_id, status, created_at);
