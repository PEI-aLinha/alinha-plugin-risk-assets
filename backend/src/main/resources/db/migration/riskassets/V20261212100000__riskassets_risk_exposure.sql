-- Optional manual estimate of the financial exposure of a risk: a range in whole euros, given by the person, never
-- calculated. Both values or neither, minimum not above maximum.
alter table riskassets.risk
    add column exposure_min_eur integer check (exposure_min_eur between 0 and 1000000000),
    add column exposure_max_eur integer check (exposure_max_eur between 0 and 1000000000),
    add constraint risk_exposure_both_or_neither
        check ((exposure_min_eur is null) = (exposure_max_eur is null)),
    add constraint risk_exposure_min_not_above_max
        check (exposure_min_eur is null or exposure_min_eur <= exposure_max_eur);
