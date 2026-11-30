-- Seed the technical administrator once inside the new configuration schema transaction, after the full ../init set.
-- Existing schemas and repeatable Save to PG must never execute this seed.
INSERT INTO a_auth_user
    (id, email, auth_vendor, auth_subject, name_from_vendor, version, dba, corp, dev, debug)
VALUES (a_uuid_v7('0001'), '1@localhost', 'debug', '1', 'name - 1', 0,
        true, true, true, true);
