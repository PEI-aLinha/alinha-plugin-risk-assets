-- What treating a risk is expected to cost and by when, given by the person, never calculated: a whole amount in
-- euros and a date. Only meaningful for a risk being mitigated; the application drops both for another treatment.
alter table riskassets.risk
    add column mitigation_cost_eur integer check (mitigation_cost_eur between 0 and 1000000000),
    add column mitigation_due_on date;
