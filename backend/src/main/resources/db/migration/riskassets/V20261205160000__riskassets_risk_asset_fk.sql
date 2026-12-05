-- A risk points at an asset of its own organization (alinha#238). The risk table was created before the asset table
-- existed, so no foreign key was possible; it must include the tenant, or a risk could point at another
-- organization's asset.

-- Links that cannot be kept: an asset that does not exist, or one of another organization (the service refused
-- neither until now). The risk stays, without an asset.
update riskassets.risk r
   set asset_id = null
 where asset_id is not null
   and not exists (select 1 from riskassets.asset a where a.tenant_id = r.tenant_id and a.id = r.asset_id);

-- MATCH SIMPLE: a risk without an asset is not checked.
alter table riskassets.risk
    add constraint risk_asset_fk foreign key (tenant_id, asset_id) references riskassets.asset (tenant_id, id);

-- Deleting an asset looks for the risks that point at it.
create index risk_asset_idx on riskassets.risk (tenant_id, asset_id);
