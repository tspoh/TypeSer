-- The configuration installer declares which preinstalled app domains and extension
-- routines its metadata can reference. Only the bootstrap owner writes these tables.
CREATE TABLE IF NOT EXISTS a_solution_scalar (
    type_id text PRIMARY KEY CHECK (type_id ~ '^1[0-9a-f]{4}$'),
    domain_name name NOT NULL UNIQUE,
    empty_value text NOT NULL,
    wire_pattern text NOT NULL,
    index_method name,
    published_sites uuid[]
);

CREATE TABLE IF NOT EXISTS a_solution_query_function (
    function_oid regprocedure PRIMARY KEY,
    extension_name name NOT NULL
);
REVOKE ALL ON TABLE a_solution_scalar, a_solution_query_function FROM PUBLIC, r1_runtime;
