--<<MD
-- Trigger type: on_configuration_saved
-- Trigger OnConfigurationSaved: init_exchange
--MD>>
INSERT INTO app_user(ref$, description$, version$)
SELECT id, 'Owner', 0 FROM a_auth_user WHERE email = '1@localhost'
ON CONFLICT (ref$) DO NOTHING;

CALL a_exchange_configure('exchange_nodes', 'fixture/1', 'MAIN', 'SUB', 'greater', '{}'::jsonb);
CALL a_exchange_configure('other_nodes', 'optional/1', 'MAIN', 'SUB', 'greater', '{}'::jsonb);
