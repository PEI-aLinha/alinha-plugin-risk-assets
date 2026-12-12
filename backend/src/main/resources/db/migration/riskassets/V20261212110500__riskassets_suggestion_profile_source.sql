-- Proposals can also come from the organization's profile (sector, size), not only from provider evidence: such a
-- proposal has no evidence behind it. Only the 'organization' source may leave source_evidence_id empty.
alter table riskassets.integration_suggestion alter column source_evidence_id drop not null;
alter table riskassets.integration_suggestion
    add constraint integration_suggestion_source_evidence_ck
    check (source_evidence_id is not null or source_provider = 'organization');
