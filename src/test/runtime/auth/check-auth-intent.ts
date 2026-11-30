import assert from "node:assert/strict";
import {authFailureMessage$, authPopupIntent$, avatarInitials$, avatarPicture$, normalizeDevelopmentAccount$} from "../../../platform/auth/auth-intent.ts";

function checkAuthIntent$() {
    assert.equal(authFailureMessage$({msg: ["d:private diagnostics", "e:Account is unavailable"]}, "Authentication failed"),
        "Authentication failed: Account is unavailable");
    assert.equal(authFailureMessage$({msg: ['e:{"v":1,"text":"Email verification is required"}']}, "Authentication failed"),
        "Authentication failed: Email verification is required");
    assert.equal(authFailureMessage$({msg: ["d:private", 'e:{"invalid":"private"}', "e:{broken"]}, "Authentication failed"),
        "Authentication failed.");
    assert.equal(authFailureMessage$({er: "Network error"}, "Authentication failed"), "Authentication failed: Network error");
    for (const [input$, output$] of [[" 4@localhost ", "4"], ["john.doe", "john.doe"], ["A_1-2", "A_1-2"]])
        assert.equal(normalizeDevelopmentAccount$(input$), output$);
    for (const input$ of ["", " ", "a@example.com", "a@localhost@localhost", "a/b", "a b", "a".repeat(65)])
        assert.throws(() => normalizeDevelopmentAccount$(input$));
    for (const [name$, email$, result$] of [
        ["Alex Morgan", "", "AM"], ["Alice", "", "A"], ["", "john.doe@example.com", "JD"],
        ["  ", "alice@example.com", "A"], ["Иван Петров", "", "ИП"], ["Élodie de Martin", "", "ÉM"],
        ["ßeta", "", "S"], ["<undefined>", "<undefined>", ""], ["", "", ""]])
        assert.equal(avatarInitials$(name$, email$), result$);
    assert.equal(avatarPicture$("", ""), undefined);
    assert.match(avatarPicture$("John Doe", "", "/missing-photo.png")!.body, />JD<\/text><image/);
    assert.doesNotMatch(avatarPicture$("John Doe", "", "javascript:alert(1)")!.body, /<image/);
    assert.match(avatarPicture$("John Doe", "", '/photo?x="&y=1')!.body, /&quot;&amp;/);
    const source$ = {}, otherSource$ = {};
    const state$ = "intent-nonce", origin$ = "http://localhost:5191";
    const login$ = {kind: "r1-auth-result", state: state$, ok: 1,
        session_id: "00000000-0000-0000-0000-000000000002", secret: "opaque_test_secret_123456"};
    const accepts$ = (data$: unknown, nonce$ = state$, actualOrigin$ = origin$, actualSource$ = source$) =>
        authPopupIntent$(data$, nonce$, actualOrigin$, actualSource$, origin$, source$);
    assert.equal(accepts$(login$), "login");
    assert.equal(accepts$({kind: "r1-auth-logout", state: state$, ok: 1}), "logout");
    assert.equal(accepts$(login$, "other-nonce"), undefined);
    assert.equal(accepts$(login$, state$, "http://other.example"), undefined);
    assert.equal(accepts$(login$, state$, origin$, otherSource$), undefined);
    for (const data$ of [null, {}, {...login$, ok: 0}, {...login$, secret: "short"}, {...login$, session_id: "invalid"}])
        assert.equal(accepts$(data$), undefined);
    console.log("PASS: local identity, Unicode initials/photo fallback, auth origin/source/nonce and malformed messages");
}

checkAuthIntent$();
