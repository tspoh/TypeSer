// Data-only fixture factory: q_filter ID-mode wire and descriptor-typed row inputs.
// No predicate implementation. Null is SQL NULL; empty_union marks a non-null,
// unselected physical union whose decoded browser value has lost that identity.
module.exports = function filterSemanticsVectors() {
    function guid(code, value) {return `00000000-0000-0000-0000-${value.toString(16).padStart(8, '0')}${(code & 65535).toString(16).padStart(4, '0')}`;}
    function leaf(comparison, right = {'1': [3, 'alpha']}, field = 1, use = true) {
        return {'1': {'1': guid(-1186, comparison), '4': use, '8': {'1': [field]}, ...(right === null ? {} : {'9': right})}};
    }
    function group(kind, children, use = true) {
        return [{'2': {'1': guid(-1187, kind), '4': use}}, ...children.map(child => ({...child, '-17': 1}))];
    }
    function vector(name, type, value, nodes, browser, sql = browser, note) {
        return {name, fields: [{id: 1, type, value}], filter: {'5': nodes}, expected: {browser, sql}, ...(note ? {note} : {})};
    }
    function scalar(name, type, value, comparison, right, expected) {
        return vector(name, type, value, [leaf(comparison, {'1': right})], expected);
    }
    function malformedLike(name, pattern, sqlstate, message) {
        return {...vector(name, 'sys_string', [3, 'Z'], [leaf(18, {'1': [3, pattern]})], 'skip', 'error',
            'Accepted host policy: invalid appearance rule is skipped; invalid SQL filter fails.'), expectedSqlError: {sqlstate, message}};
    }
    function filled(name, type, value, expected) {return vector(name, type, value, [leaf(6, null)], expected);}
    function twoFields(name, type, left, right, comparison, browser, sql = browser, note) {
        const result = vector(name, type, left, [leaf(comparison, {'2': {'1': [2]}})], browser, sql, note);
        result.fields.push({id: 2, type, value: right}); return result;
    }
    const empty = '00000000-0000-0000-0000-000000000001';
    const first = '01900000-0000-7000-8000-000000000001';
    const next = '01900000-0000-7000-8000-000000010001';
    const vectors = [
        scalar('string-case-trailing-spaces', 'sys_string', [3, 'alpha'], 19, [3, 'ALPHA   '], true),
        scalar('string-empty-vs-spaces', 'sys_string', [3, ''], 19, [3, '   '], true),
        scalar('string-leading-space-retained', 'sys_string', [3, ' alpha'], 19, [3, 'alpha'], false),
        scalar('string-tab-retained', 'sys_string', [3, 'alpha\t'], 19, [3, 'alpha'], false),
        filled('string-space-only-not-filled', 'sys_string', [3, '  '], false),
        filled('string-tab-is-filled', 'sys_string', [3, '\t'], true),
        scalar('scalar-zero-equal', 'sys_any_number', [2, 0], 19, [2, 0], true),
        scalar('scalar-negative-less', 'sys_any_number', [2, -2.5], 7, [2, 0], true),
        filled('scalar-zero-not-filled', 'sys_any_number', [2, 0], false),
        filled('scalar-false-filled', 'sys_bool', [1, 0], true),
        scalar('scalar-null-equality-unknown', 'sys_string', null, 19, [3, 'alpha'], 'unknown'),
        filled('scalar-null-not-filled', 'sys_string', null, false),
        scalar('temporal-utc-equal', 'sys_timestamp', [4, '2026-01-15T12:34:56.123Z'], 19, [4, '2026-01-15T12:34:56.123Z'], true),
        filled('temporal-empty-not-filled', 'sys_timestamp', [4, '0001-01-01T00:00:00.000Z'], false),
        twoFields('union-boolean-before-number', 'sys_any_scalar_ref_union', [1, 0], [2, 0], 7, true),
        twoFields('union-number-before-string', 'sys_any_scalar_ref_union', [2, 100], [3, 'A'], 7, true),
        scalar('union-selected-empty-string-equal', 'sys_any_scalar_ref_union', [3, ''], 19, [3, '  '], true),
        filled('union-selected-false-filled', 'sys_any_scalar_ref_union', [1, 0], true),
        twoFields('union-null-equality-unknown', 'sys_any_scalar_ref_union', null, [2, 0], 19, 'unknown'),
        twoFields('union-empty-identity-lost-equal', 'sys_any_scalar_ref_union', {empty_union: true}, {empty_union: true}, 19, 'unknown', true, 'Documented limitation: browser decoding cannot distinguish SQL NULL and an unselected union.'),
        twoFields('union-empty-identity-lost-rank', 'sys_any_scalar_ref_union', {empty_union: true}, [2, 0], 7, 'unknown', true, 'Documented limitation: SQL unselected family 0 is lost on browser decoding.'),
        twoFields('ref-equality-same-identity', 'app_user', [0, first], [0, first], 19, true),
        twoFields('ref-equality-distinct-identity', 'app_user', [0, first], [0, next], 19, false),
        twoFields('ref-relational-uuid-order', 'app_user', [0, first], [0, next], 7, true, true, 'Relational q_filter ordering compares UUID identity; list ORDER BY presentation is outside this matrix.'),
        filled('ref-typed-empty-not-filled', 'app_user', [0, empty], false),
        scalar('contains-case-insensitive', 'sys_string', [3, 'alpha'], 20, [3, 'PH'], true),
        scalar('begins-with-case-insensitive', 'sys_string', [3, 'alpha'], 9, [3, 'AL'], true),
        scalar('like-wildcard-class', 'sys_string', [3, 'alpha'], 18, [3, 'a%[hH]_'], true),
        scalar('like-slash-escaped-wildcards', 'sys_string', [3, 'a%_'], 18, [3, 'a/%/_'], true),
        scalar('like-slash-escaped-slash', 'sys_string', [3, 'a/b'], 18, [3, 'a//b'], true),
        scalar('like-negated-range', 'sys_string', [3, 'Z'], 18, [3, '[^A-C]'], true),
        scalar('like-newline-wildcard', 'sys_string', [3, 'a\nb'], 18, [3, 'a_b'], true),
        malformedLike('like-trailing-escape-invalid', 'broken/', 'P0001', 'LIKE pattern ends with an escape'),
        malformedLike('like-negated-empty-class-invalid', '[^]', '2201B', 'brackets [] not balanced'),
        malformedLike('like-empty-class-invalid', '[]', 'P0001', 'LIKE character class is empty'),
        scalar('like-escaped-caret-member', 'sys_string', [3, '^'], 18, [3, '[/^]'], true),
        scalar('like-negated-literal-caret-match', 'sys_string', [3, 'Z'], 18, [3, '[^/^]'], true),
        scalar('like-negated-literal-caret-reject', 'sys_string', [3, '^'], 18, [3, '[^/^]'], false),
        vector('in-list-normalized-match', 'sys_string', [3, 'BETA '], [leaf(4, {'3': [[3, 'alpha'], [3, 'beta']]})], true),
        vector('in-empty-list-false-even-null', 'sys_string', null, [leaf(4, {'3': []})], false),
        vector('and-false-dominates-unknown', 'sys_string', null, [leaf(19), leaf(19, {'1': [3, 'beta']}, 2)], false),
        vector('or-true-dominates-unknown', 'sys_string', null, group(2, [leaf(19), leaf(19, {'1': [3, 'beta']}, 2)]), true),
        vector('not-unknown-retains-unknown', 'sys_string', null, group(3, [leaf(19)]), 'unknown'),
        vector('disabled-group-ignores-children', 'sys_string', null, group(2, [leaf(19)], false), true),
    ];
    vectors.find(value => value.name === 'and-false-dominates-unknown').fields.push({id: 2, type: 'sys_string', value: [3, 'gamma']});
    vectors.find(value => value.name === 'or-true-dominates-unknown').fields.push({id: 2, type: 'sys_string', value: [3, 'beta']});
    return vectors;
};
