// Run against the published choice laboratory. The application API executes a_call_www_choice under its ordinary site/RLS context.
import assert from "node:assert/strict"
import {localHttpFetch} from "../../tooling/application/local-http.mjs"

const origin = process.argv[2] ?? "http://localhost:15411"
assert.match(origin, /^http:\/\/localhost:\d+$/)
const headers = {Origin: origin, "Content-Type": "application/json"}
const post = (path, body) => localHttpFetch(origin + "/api/" + path, {method: "POST", headers, body: JSON.stringify(body)})
const auth = await post("auth/init", {devUser: "1"})
const user = await auth.json()
assert.equal(user.configuration_schema, "dev_p1")
assert.equal(user.email, "1@localhost")
headers.Cookie = auth.headers.getSetCookie().map(value => value.split(";")[0]).find(value => value.startsWith("R1_SESSION_"))
assert.ok(headers.Cookie)
async function choices(type, text, parameters = [], error, options = {}) {
    const reply = await (await post("runtime/choice", {type: type.toString(16).padStart(4, "0"), text, parameters, ...options})).json()
    if (error) {
        assert.notEqual(reply.ok, 1)
        assert.match(JSON.stringify(reply.msg ?? reply.er), error)
    } else {
        assert.equal(reply.ok, 1, JSON.stringify(reply.msg ?? reply.er))
        return reply.rows
    }
}
const dependent = 697, scenario = 704
const filter = (target, field, type, value) => ({name: "Filter", target, path: [field], type, values: [value], list: false})
try {
    const [north] = await choices(dependent, "ART-42")
    assert.equal(north?.["-2"], "Болт М8")
    assert.equal(north["4"], undefined, "The search-only article stays out of the projection")
    for (const text of ["болт ART-42", "art-42  бол"]) assert.deepEqual(await choices(dependent, text), [north])
    assert.deepEqual(await choices(dependent, "South ART-42"), [])
    const words = {word_search: true}
    for (const text of ["М8", "Болт М8", "м8 бол", "м8 ART-42"]) {
        assert.ok((await choices(dependent, text, [], undefined, words)).some(row => row["-1"] === north["-1"]), text)
    }
    assert.deepEqual(await choices(dependent, "М8 ART-42 missing-word", [], undefined, words), [])
    for (const text of ["€".repeat(682), "€".repeat(682) + "x", "😀".repeat(600), "€".repeat(400) + " " + "€".repeat(400)]) {
        assert.deepEqual(await choices(dependent, text, [], undefined, words), [])
    }
    await choices(dependent, " ", [], /Word search requires/, words)
    await choices(dependent, "М8", [], /Word search requires/, {word_search: "true"})
    const catalog = filter(scenario, 11, -2106, [0, north["-1"]])
    const mixed = filter(scenario, 12, -57, [3, "art-42"])
    const other = filter(dependent, -1, dependent, [0, north["-1"]])
    const sample = await choices(scenario, "ERP", [catalog, mixed, other])
    assert.ok(sample.some(row => row["-2"] === "ERP choice sample"), "Reference domain, composite literal and unrelated branch")
    assert.deepEqual(await choices(dependent, "ART-42", [catalog, mixed, other]), [north])
    const phrase = await choices(scenario, "ERP choice sample", [catalog, mixed, other], undefined, words)
    assert.ok(phrase.some(row => row["-2"] === "ERP choice sample"))
    assert.deepEqual(await choices(scenario, "ERP", [catalog, filter(scenario, 12, -57, [2, 42])]), [])
    await choices(dependent, "x ".repeat(21), [], /20 words/)
    await choices(dependent, "", [filter(scenario, 11, -2106, [3, "bad"])], /incompatible/i)
    console.log("PASS PostgreSQL choice provider: reference and mixed unions, branch isolation, domain validation, search-only article, word conjunction and limit")
} finally {
    await post("auth/logout", {})
}
