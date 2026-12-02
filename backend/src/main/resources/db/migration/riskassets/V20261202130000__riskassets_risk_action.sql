-- Roadmap actions linked to a risk's mitigation (US36, risk-assets#6). Ids only: the action belongs to the assessment
-- plugin (schema assessment), so there is no foreign key to it. The rows belong to the risk and go with it; the
-- tenant is the risk's. control_id is the catalogue control of the action when the link was made (null for a
-- proposed action), so the next roadmap can still rank that control's action by the risk.
create table riskassets.risk_action (
    risk_id    uuid not null references riskassets.risk (id) on delete cascade,
    action_id  uuid not null,
    control_id text check (char_length(control_id) between 1 and 100),
    primary key (risk_id, action_id)
);

create index risk_action_action_idx on riskassets.risk_action (action_id);
