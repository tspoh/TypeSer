import {randomUUID} from 'node:crypto';
import {results} from './probe.mjs';
import {numbering} from './numbering.mjs';
import {independent} from './independent.mjs';
import {replacement,moves} from './replacement.mjs';
import {decision} from './decision.mjs';
import {selection} from './selection.mjs';
import {identity} from './identity.mjs';
import {paths} from './paths.mjs';
import {parents} from './parents.mjs';
import {ranges} from './ranges.mjs';
import {revoked} from './fixed.mjs';
import {dynamic} from './dynamic.mjs';
import {masters} from './masters.mjs';
import {occupied} from './cascaded.mjs';
import {explicit} from './explicit.mjs';
import {slicePackets} from './slices.mjs';
import {snapshot} from './snapshot.mjs';
import {periodic} from './periodic.mjs';

// Use the same assertions and disposable metadata as the comparative CLI.
// The timed matrix and throughput runs remain separate experiments.
export async function concurrentWrites(t) {
    const name='regression-'+randomUUID();
    const out=results(name);
    out.put('start',{run:t.run,oids:t.oids});
    console.log('Concurrent write evidence',name);
    const tests=[numbering,independent,replacement,moves,periodic,selection,decision,identity,paths,parents,
        revoked,ranges,dynamic,snapshot,masters,occupied,explicit,slicePackets];
    for (const test of tests) {
        await test(t,out,{observe:false,quick:true});
        console.log('Concurrent writes passed',test.name);
    }
    out.put('end',{run:t.run,oids:t.oids});
}
