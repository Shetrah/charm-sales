-- Accept usable field GPS fixes and sample movement often enough for a live trail.
-- Existing administrator overrides are preserved; only untouched defaults change.
begin;

update charm.employee_location_settings
set maximum_accuracy_meters=case when maximum_accuracy_meters=150 then 250 else maximum_accuracy_meters end,
    update_interval_seconds=case when update_interval_seconds=60 then 30 else update_interval_seconds end,
    minimum_distance_meters=case when minimum_distance_meters=25 then 10 else minimum_distance_meters end,
    updated_at=now()
where id=true;

notify pgrst,'reload schema';
commit;
