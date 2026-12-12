-- A vendor (supplier) is registered as an asset of type VENDOR, with the date its next review is due. The date is kept
-- only for a vendor; the application drops it for another type.
alter table riskassets.asset drop constraint asset_type_check;
alter table riskassets.asset
    add constraint asset_type_check
        check (type in ('SERVER','NETWORK','APPLICATION','DATABASE','EQUIPMENT','CLOUD_SERVICE','STORAGE','OT_SYSTEM','VENDOR','OTHER')),
    add column next_review_on date;
