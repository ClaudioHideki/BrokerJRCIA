-- Widen the storage envelope for live QR media while preserving the Meta source limit.
SET LOCAL lock_timeout = '1s';
ALTER TABLE messaging_media DROP CONSTRAINT messaging_media_byte_size_check,
 ADD CONSTRAINT messaging_media_byte_size_check
 CHECK(byte_size BETWEEN 1 AND CASE WHEN source='META' THEN 16777216 ELSE 20971520 END) NOT VALID;
ALTER TABLE media_private_objects DROP CONSTRAINT media_private_objects_plain_byte_size_check,
 DROP CONSTRAINT media_private_objects_cipher_byte_length_check,
 ADD CONSTRAINT media_private_objects_plain_byte_size_check CHECK(plain_byte_size BETWEEN 1 AND 20971520) NOT VALID,
 ADD CONSTRAINT media_private_objects_cipher_byte_length_check CHECK(cipher_byte_length BETWEEN 1 AND 37282768) NOT VALID;
