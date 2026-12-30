import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';

// The release tree is pinned independently of the branch under test and of
// legacyRevision() (the schema prior to the first exchange implementation).
export const released='f878d953bb3b46635859b51b7946105938f03ae3';
// Last public version before the accounting enum change (v2.0.18).
export function preAccounting() {return 'b80286cd6551efbce96f04f7f41ce797b0b078cc';}
const files=new Map();
export function releasedFiles(revision=released) {
    if(revision===true) revision=released;
    assert([released,preAccounting()].includes(revision));
    if(files.has(revision))return files.get(revision);
    const run=(args,input)=>execFileSync('git',['--no-optional-locks',...args],{
        input,windowsHide:true,maxBuffer:64*1024*1024,
    });
    const names=run(['ls-tree','-r','--name-only',revision,'--','src/platform','src/sql/runtime',
        'src/sql/bootstrap','src/java/p/root/PgRuntimeInstaller.java','src/test/postgres/exchange/model','solutions.demo/empty_template'])
        .toString().trim().split(/\r?\n/).filter(name=>/\.(tsx?|java|sql|css)$/.test(name));
    const data=run(['cat-file','--batch'],names.map(name=>revision+':'+name+'\n').join(''));
    let at=0;
    const result=new Map();
    for(const name of names) {
        const end=data.indexOf(10,at);
        const [,size]=data.toString('ascii',at,end).match(/^[a-f0-9]{40} blob (\d+)$/);
        at=end+1;
        result.set(name,data.toString('utf8',at,at+Number(size)).replaceAll('\r\n','\n'));
        at+=Number(size);
        assert.equal(data[at++],10);
    }
    assert.equal(at,data.length);
    files.set(revision,result);
    return result;
}

export function releasedSource(name,revision=released) {
    const source=releasedFiles(revision).get(name);
    assert(source,name);
    return source;
}
