import assert from 'node:assert/strict';
import {parsePgStatus$, pgComparisonCaption$} from '../fixtures/home-pg-status.ts';

function check() {
    const equal = {configuratorId: 6200, available: true, generatorInvalidated: false, publicationPending: false,
        platformDiffers: false, configurationDiffers: false, platformChangedFromFirstDev: null};
    const status = parsePgStatus$({configurations: {2: {qa: equal}}});
    assert.equal(pgComparisonCaption$('qa', status.configurations[2].qa, '').label$, '');
    const platform = pgComparisonCaption$('qa', {...equal, platformDiffers: true}, '');
    assert.equal(platform.label$, 'p!'); assert.match(platform.tooltip$, /Platform differs/);
    const configuration = pgComparisonCaption$('prod', {...equal, configurationDiffers: true}, '');
    assert.equal(configuration.label$, 'c!'); assert.match(configuration.tooltip$, /Configuration differs/);
    assert.equal(pgComparisonCaption$('qa', {...equal, platformDiffers: true, configurationDiffers: true}, '').label$, 'p! c!');
    const first = pgComparisonCaption$('dev', {...equal, platformChangedFromFirstDev: true}, '');
    assert.equal(first.label$, ''); assert.match(first.tooltip$, /first valid dev snapshot/);
    assert.equal(pgComparisonCaption$('dev', {...equal, platformDiffers: true, platformChangedFromFirstDev: true}, '').label$, 'p!');
    const missing = pgComparisonCaption$('qa', {...equal, available: false}, '');
    assert.equal(missing.label$, 'p! c!'); assert.match(missing.tooltip$, /Comparison unavailable/);
    assert.match(pgComparisonCaption$('dev', {...equal, generatorInvalidated: true}, '').tooltip$, /generator changed/);
    assert.match(pgComparisonCaption$('qa', {...equal, publicationPending: true}, '').tooltip$, /unconfirmed/);
    assert.match(pgComparisonCaption$('qa', equal, 'HTTP 503').tooltip$, /HTTP 503/);
    assert.match(pgComparisonCaption$('qa', {...equal, platformDiffers: null, configurationDiffers: null}, '').tooltip$, /no valid dev baseline/);
    assert.throws(() => parsePgStatus$({configurations: {2: {qa: {...equal, platformDiffers: 'false'}}}}), /Invalid PG comparison/);
    assert.throws(() => parsePgStatus$({configurations: {fixture_b: {qa: equal}}}), /identity/);
    console.log('PG Home comparison: 13 scenarios passed.');
}
check();
