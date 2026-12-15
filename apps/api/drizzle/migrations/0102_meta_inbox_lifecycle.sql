CREATE POLICY lifecycle_migrator ON meta_inboxes TO jrc_migrator USING(true) WITH CHECK(true);
INSERT INTO lifecycle_purge_catalogue(table_name) VALUES('meta_inboxes');
