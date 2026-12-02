-- A risk points only at an asset of its own organization (alinha#238). The key includes the tenant, as the risk
-- migration asked once the inventory had a table, so a risk can never point at another organization's asset.

-- Links that cannot satisfy the key (an unknown id, or another organization's asset) are cleared first. They carry
-- no information: the application never showed them as a link. The version moves so an open form sees the change.
-- How many were cleared is logged; a plugin migration does not write the core's audit schema.
do $$
declare
    cleared bigint;
begin
    update riskassets.risk r
       set asset_id = null, version = version + 1, updated_at = now()
     where asset_id is not null
       and not exists (select 1 from riskassets.asset a where a.tenant_id = r.tenant_id and a.id = r.asset_id);

    get diagnostics cleared = row_count;
    if cleared > 0 then
        raise warning 'riskassets: cleared % risk(s) linked to no asset of their organization', cleared;
    end if;
end
$$;

-- Deleting an asset clears the link (only asset_id, never tenant_id). The application clears it first, with an
-- audit entry per risk; the key's action is the safety net.
alter table riskassets.risk
    add constraint risk_asset_fk foreign key (tenant_id, asset_id)
        references riskassets.asset (tenant_id, id) on delete set null (asset_id);

create index risk_tenant_asset_idx on riskassets.risk (tenant_id, asset_id) where asset_id is not null;
