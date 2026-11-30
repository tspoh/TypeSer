import assert from 'node:assert/strict';
import {configurationJsCaption$, jsReadinessCaption$, parseHealthStatus$} from '../fixtures/home-health-status.ts';

function check() {
    function health(app) { return parseHealthStatus$({java:'17', apps:{6210:app}}); }
    const ready = {js:'7', pg:'9007199254740993', jsPg:'9007199254740993', ready:true};
    assert.equal(jsReadinessCaption$(6210,health(ready)).label$, '(js)'); // JS and PG counters need not be equal.
    const stale = jsReadinessCaption$(6210,health({...ready, jsPg:'9007199254740992', ready:false}));
    assert.equal(stale.label$, '(js!!!)');
    assert.match(stale.tooltip$, /built for PG 9007199254740992; current PG is 9007199254740993/);
    assert.match(stale.tooltip$, /The configuration is being updated/);
    assert.match(jsReadinessCaption$(6210,health({js:'0',pg:'1',jsPg:'0',ready:false})).tooltip$, /JS bundle has not been published/);
    assert.match(jsReadinessCaption$(6210,health({js:'0',pg:'0',jsPg:'0',ready:false})).tooltip$, /PG configuration has not been published/);
    assert.match(jsReadinessCaption$(6210,health({...ready,ready:false})).tooltip$, /JS publication is not ready/);
    assert.equal(jsReadinessCaption$(6210,health({js:null,pg:'1',jsPg:null,ready:null})).label$, '');
    assert.match(jsReadinessCaption$(6210,health({js:'7',pg:'12'})).tooltip$, /readiness is unknown/);
    assert.equal(jsReadinessCaption$(6210,health({js:'7',pg:'12'})).label$, '(?)');
    assert.match(jsReadinessCaption$(6410,health(ready)).tooltip$, /6410: JS readiness is unknown/);
    assert.match(jsReadinessCaption$(6210,{version$:null,error$:'HTTP 503'}).tooltip$, /HTTP 503/);
    assert.equal(jsReadinessCaption$(6210,{version$:null,error$:'HTTP 503'}).label$, '(?)');
    assert.match(jsReadinessCaption$(6210,health({...ready,ready:'false'})).tooltip$, /readiness is unknown/);
    assert.equal(parseHealthStatus$({java:'9007199254740993',apps:{}}).version$,9007199254740993n);
    assert.equal(parseHealthStatus$({java:17,apps:{}}).version$,null);
    assert.equal(configurationJsCaption$([6210], health(ready)).label$, '(js)');
    assert.equal(configurationJsCaption$([6210,6240], parseHealthStatus$({java:'17', apps:{6210:ready,6240:{...ready,ready:false}}})).label$, '(js!!!)');
    assert.equal(configurationJsCaption$([6210,6240], health(ready)).label$, '(?)');
    assert.equal(configurationJsCaption$([6210], {version$:null,error$:'HTTP 503'}).label$, '(?)');
    const changed = {apps$:{6210:{changed:true,error:''}},error$:''};
    const unchanged = {apps$:{6210:{changed:false,error:''}},error$:''};
    const unknown = {apps$:{6210:{changed:null,error:'No published SHA'}},error$:''};
    assert.equal(jsReadinessCaption$(6210,health(ready),changed).label$, '(js!)');
    assert.equal(jsReadinessCaption$(6210,health(ready),unchanged).label$, '(js)');
    assert.equal(jsReadinessCaption$(6210,health(ready),unknown).label$, '(?)');
    assert.equal(jsReadinessCaption$(6210,health({...ready,ready:false}),changed).label$, '(js!!!)');
    assert.equal(configurationJsCaption$([6210],health(ready),changed).label$, '(js!)');
    assert.equal(configurationJsCaption$([6210],health(ready),unknown).label$, '(?)');
    assert.match(jsReadinessCaption$(6210,health({...ready,publishedAt:'2026-10-18T10:00:00Z',gitSha:'a'.repeat(40)}),unchanged).tooltip$, /Published:.*Git:/);
    console.log('Home JS readiness: 23 scenarios passed.');
}
check();
