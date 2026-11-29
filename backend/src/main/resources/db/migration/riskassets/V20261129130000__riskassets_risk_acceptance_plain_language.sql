-- Why an accepted risk is accepted (ISO/IEC 27005: an acceptance decision is recorded with its reason), and the risk
-- in plain words for the Designated Officer (risk-assets#5). The service requires the justification whenever the
-- treatment is ACCEPT; the table only keeps it from outliving that treatment.
alter table riskassets.risk
    add column acceptance_justification text check (char_length(acceptance_justification) between 1 and 1000),
    add column plain_language           text check (char_length(plain_language) between 1 and 300),
    add constraint risk_justification_only_when_accepted
        check (acceptance_justification is null or treatment = 'ACCEPT');
