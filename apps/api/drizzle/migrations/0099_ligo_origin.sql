ALTER TABLE automation_definitions
 ADD COLUMN ligo_bot text,
 ADD COLUMN ligo_group text,
 ADD COLUMN ligo_revision text,
 ADD COLUMN ligo_hash text,
 ADD CONSTRAINT ligo_origin_complete CHECK (
   num_nonnulls(ligo_bot,ligo_group,ligo_revision,ligo_hash)=0 OR
   (num_nonnulls(ligo_bot,ligo_group,ligo_revision,ligo_hash)=4 AND
    ligo_bot ~ '^[a-f0-9]{24}$' AND ligo_group ~ '^[a-f0-9]{24}$' AND
    ligo_revision ~ '^[A-Za-z0-9_.-]{1,80}$' AND ligo_hash ~ '^[a-f0-9]{64}$')
 );
CREATE UNIQUE INDEX automation_ligo_origin
 ON automation_definitions(organization_id,ligo_bot,ligo_group,ligo_revision)
 WHERE ligo_bot IS NOT NULL;
