-- Exercise the same literal word prefixes in SKU lists and reference choices.
BEGIN READ ONLY;
SET LOCAL search_path = demo_typeser, pg_temp;

DO $check$
DECLARE
    actor a_ctx;
    result a_result;
    answer jsonb;
    request jsonb := '{"1":"00000000-0000-0000-0000-00000d7bffec","2":[[-2]],"3":{},"4":{},
                       "5":{"1":{"1":[-2]},"6":true},"14":[false,false]}';
    term text;
    matches boolean;
    long_word text := repeat('€', 900);
BEGIN
    SELECT id INTO STRICT actor.current_user_ref FROM a_auth_user WHERE dba AND email = '1@localhost';
    actor.real_user_ref := actor.current_user_ref;
    actor.site := a_runtime_site_ref(2::smallint);
    CALL a_set_user_context(actor);
    result.failed := false;

    -- The demo SKU name is bounded. Check an unbounded field value separately.
    ASSERT a_search_word_prefix('ABC ' || long_word, '€');
    ASSERT a_search_word_prefix(long_word, repeat('€', 800));
    ASSERT NOT a_search_word_prefix('X' || long_word, repeat('€', 800));
    ASSERT a_search_word_prefix('ABC  ART-42', 'ART-');
    ASSERT NOT a_search_word_prefix('ART-42', 'A%');
    ASSERT NOT a_search_word_prefix(E'ABC\tART-42', 'ART-');

    FOR term, matches IN SELECT * FROM (VALUES
        ('oAt rol', true), ('ats', false), (repeat('€', 682), false),
        (repeat('€', 682) || 'x', false), (repeat('€', 800), false),
        (repeat('😀', 600), false), (repeat('€', 400) || ' ' || repeat('€', 400), false)
    ) AS cases(input, expected) LOOP
        CALL a_call_www_choice(actor, result,
            jsonb_build_object('type','0d7b','text',term,'word_search',true), answer);
        ASSERT NOT result.failed, result.msg::text;
        ASSERT (jsonb_array_length(answer->'rows') > 0) = matches, answer::text;
        CALL a_call_www_view_query(actor, result, jsonb_set(request, '{5,2}', to_jsonb(term)), answer);
        ASSERT NOT result.failed, result.msg::text;
        ASSERT ((answer #>> '{14,0}')::integer > 0) = matches, answer::text;
    END LOOP;
END $check$;
ROLLBACK;
