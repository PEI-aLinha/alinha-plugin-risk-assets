-- Risk status, review date, residual risk and technical description (risk-assets#19).
-- The status follows the treatment while the risk is open (so ACCEPTED never disagrees with treatment = ACCEPT);
-- TREATED and ARCHIVED are set by the consultant. The residual risk is the one expected after the treatment: both
-- values or neither, and never above the current score.
alter table riskassets.risk
    add column status              text    not null default 'OPEN'
        check (status in ('OPEN', 'IN_TREATMENT', 'TREATED', 'ACCEPTED', 'ARCHIVED')),
    add column archived_reason     text    check (char_length(archived_reason) between 1 and 500),
    add column description         text    check (char_length(description) between 1 and 2000),
    add column review_months       integer check (review_months in (3, 6, 12)),
    add column next_review_at      date,
    add column residual_likelihood integer check (residual_likelihood between 1 and 10),
    add column residual_impact     integer check (residual_impact between 1 and 10),
    add constraint risk_archived_reason_iff_archived
        check ((status = 'ARCHIVED') = (archived_reason is not null)),
    add constraint risk_residual_both_or_neither
        check ((residual_likelihood is null) = (residual_impact is null)),
    add constraint risk_residual_not_above_score
        check (residual_likelihood is null or residual_likelihood * residual_impact <= score);

-- Existing risks get the status their treatment implies.
update riskassets.risk set status = 'ACCEPTED' where treatment = 'ACCEPT';
update riskassets.risk set status = 'IN_TREATMENT' where treatment is not null and treatment <> 'ACCEPT';

alter table riskassets.risk alter column status drop default;

-- The register hides archived risks by default.
create index risk_tenant_status_idx on riskassets.risk (tenant_id, status);
