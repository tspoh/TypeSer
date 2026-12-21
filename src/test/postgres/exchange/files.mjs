import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {
    existsSync,lstatSync,mkdirSync,readFileSync,realpathSync,renameSync,unlinkSync,writeFileSync
} from 'node:fs';
import path from 'node:path';
import {save} from './stand.mjs';

export const sha256=data=>createHash('sha256').update(data).digest('hex');
const uuid=s=>typeof s==='string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(s)
    && s!=='00000000-0000-0000-0000-000000000000';
const number=n=>Number.isSafeInteger(n) && n>=0 && n<=9999999999;
const utf8=bytes=>new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);

export class Refusal extends Error {
    constructor(code,action,details={}) {
        super(code);
        this.code=code;
        this.action=action;
        this.details=details;
    }
}

// The same wire contract is used by the JDBC and direct PG acceptance paths.
// Never infer a decision from free text, an HTTP status or a debug message.
export function accepted(result) {
    if (result?.ok===1 && typeof result.body==='string') return result.body;
    const {code,expected,msg}=result??{};
    if (result?.ok===0 && typeof code==='string' && Array.isArray(msg) && msg.length===1 &&
        typeof msg[0]==='string' && msg[0].startsWith('e:')) {
        let e;
        try {e=JSON.parse(msg[0].slice(2));} catch { /* unknown response */ }
        if (e?.v===1 && e.text==='typeser-exchange/2 '+code) {
            if (['export_released','exchange_refused'].includes(code)) throw new Refusal(code,'reconcile');
            if (['exchange_access_denied','exchange_mode_denied','exchange_wrong_channel','exchange_channel_inactive',
                'exchange_address_mismatch','exchange_export_mismatch','exchange_dictionary_changed'].includes(code))
                throw new Refusal(code,'deny');
            if (['message_mismatch','exchange_no_archive','exchange_number_exhausted'].includes(code)) throw new Refusal(code,'stop');
            if (code==='exchange_number_gap' && number(expected) && expected>0)
                throw new Refusal(code,'restore',{expected});
            if (['exchange_invalid_header','exchange_invalid_envelope','exchange_invalid_json','exchange_old_number',
                'exchange_invalid_item','exchange_invalid_uuid','exchange_invalid_parameters','exchange_invalid_number',
                'exchange_source_domain','exchange_inapplicable_field','exchange_duplicate_key','exchange_missing_field',
                'exchange_extra_field','exchange_hook_forbidden','exchange_operation_id_forbidden',
                'exchange_unplanned_change','exchange_wrong_group','exchange_item_refused','exchange_atomic_required',
                'exchange_out_of_plan','exchange_forbidden_continuation','exchange_invalid_phase',
                'exchange_incomplete_operation','exchange_revision_changed'].includes(code))
                throw new Refusal(code,'reject');
        }
    }
    throw new Refusal('unknown_result','reconcile');
}

function safe(file,folder=false) {
    const p=path.resolve(file);
    assert(p.startsWith(process.cwd()+path.sep));
    if (existsSync(p)) {
        const s=lstatSync(p,{bigint:true});
        assert.equal(realpathSync(p),p);
        assert(!s.isSymbolicLink() && (folder?s.isDirectory():s.isFile() && s.nlink===1n));
        return [s.dev,s.ino,s.birthtimeNs].join('/');
    }
    return null;
}

export function area(...parts) {
    assert(['.local','secrets'].includes(parts[0]));
    let parent=process.cwd();
    for (const part of parts) {
        assert(/^(?:\.local|[a-z0-9_-]+)$/.test(part));
        parent=path.join(parent,part);
        if (!safe(parent,true)) mkdirSync(parent,{mode:0o700});
        assert(safe(parent,true));
    }
    return parent;
}

export function readState(file) {
    assert(safe(file),'No verified state');
    return JSON.parse(utf8(readFileSync(file)));
}

export function checkpoint(file,data) {
    safe(file);
    save(file,data);
}

function identity(record) {
    return {run:record.run,owner:record.owner,cycle:record.cycle,contract:record.contract};
}

// One owner per run, protected by the test runner's exclusive session lock.
// Both the directory marker and the journalled file identity must match
// before moving or removing anything. The original lives outside the inbox.
export class Transfer {
    constructor(record,persist,points,fault=()=>{}) {
        this.record=record;
        this.persist=persist;
        this.points=points;
        this.fault=fault;
        this.calls={export:0,import:0};
        assert(uuid(record.run) && uuid(record.owner) && uuid(record.cycle) && record.contract && record.plan);
        assert(points.length===2 && points[0].side===points[1].peer && points[0].peer===points[1].side);
        for (const end of points) assert(/^[A-Z][A-Z0-9_]*$/.test(end.side));
        const dirs=['secrets','.local'].map(base=>{
            const parent=area(base,'exchange',record.run);
            const dir=path.join(parent,record.cycle);
            const tag=path.join(dir,'owner.json');
            if (!safe(dir,true)) {
                mkdirSync(dir,{mode:0o700});
                writeFileSync(tag,JSON.stringify(identity(record)),{flag:'wx',mode:0o600,flush:true});
            }
            assert.deepEqual(readState(tag),identity(record));
            return dir;
        });
        [this.private,this.shared]=dirs;
        record.transfers??={};
        this.persist();
    }
    point(name) {
        const end=this.points.find(e=>e.side===name);
        assert(end);
        return end;
    }
    intent(label,from,initial={}) {
        assert(/^[a-zA-Z0-9_-]+$/.test(label) && !Object.hasOwn(Object.prototype,label));
        const source=this.point(from);
        const params={from,to:source.peer,channel:this.record.cycle,contract:this.record.contract,plan:this.record.plan,
            principal:source.principal,filter:initial.filter??null,omitNumber:!!initial.omitNumber};
        if (params.filter!==null) {
            assert(typeof source.filtered==='function' && uuid(initial.dictionary));
            params.dictionary=initial.dictionary;
        }
        const prior=this.record.transfers[label];
        if (prior) {
            assert.deepEqual(prior.params,params,'Export intent differs');
            assert(uuid(prior.id));
            return prior;
        }
        const created={id:randomUUID(),params,files:{},quarantine:[],attempts:[]};
        this.record.transfers[label]=created;
        this.persist();
        this.fault(label,'intent');
        return created;
    }
    bound(pack) {
        assert(Object.values(this.record.transfers).includes(pack) && uuid(pack.id));
        assert.equal(pack.params.channel,this.record.cycle);
        assert.equal(pack.params.contract,this.record.contract);
        assert.equal(pack.params.plan,this.record.plan);
        const source=this.point(pack.params.from);
        assert.equal(source.peer,pack.params.to);
        assert.deepEqual(source.principal,pack.params.principal);
        return source;
    }
    name(pack) {
        this.bound(pack);
        assert(number(pack.n) && pack.n>0);
        return `msg-${pack.params.from.toLowerCase()}-${pack.n}.json`;
    }
    file(pack,slot='shared') {
        assert(slot==='shared'||slot==='private');
        const dir=this[slot];
        assert.deepEqual(readState(path.join(dir,'owner.json')),identity(this.record));
        return path.join(dir,this.name(pack));
    }
    check(pack,bytes) {
        const text=utf8(bytes);
        assert(!text.startsWith('\ufeff') && Buffer.from(text).equals(bytes));
        const envelope=JSON.parse(text);
        const h=envelope.header;
        assert.equal(envelope.protocol,'typeser-exchange/2');
        assert(Array.isArray(envelope.items));
        assert.equal(h.from,pack.params.from);
        assert.equal(h.to,pack.params.to);
        assert.equal(h.channel_id,pack.params.channel);
        assert.equal(h.contract_id,pack.params.contract);
        assert.equal(h.exchange_plan,pack.params.plan);
        assert(number(h.message_no) && h.message_no>0 && number(h.received_no));
        if (pack.n!==undefined) {
            assert.equal(h.message_no,pack.n);
            assert.equal(h.received_no,pack.ack);
            assert.equal(sha256(bytes),pack.digest);
        }
        return envelope;
    }
    async query(pack,byNumber=false) {
        const source=this.bound(pack);
        assert(!byNumber || number(pack.n) && pack.n>0);
        this.calls.export++;
        const result=!byNumber && pack.params.filter!==null?
            await source.filtered(pack.id,pack.params.filter,pack.params.dictionary):
            await source.send('export',{
            node_code:pack.params.to,expected_channel_id:pack.params.channel,export_id:pack.id,
            retry_message_no:byNumber?pack.n:pack.params.omitNumber && !pack.recovering?undefined:0
        });
        const bytes=Buffer.from(accepted(result),'utf8');
        this.check(pack,bytes);
        return bytes;
    }
    owner(pack,slot,file) {
        const current=safe(file);
        const staged=pack.files[slot];
        if (current && staged?.temp) {
            assert(uuid(staged.temp));
            assert(!safe(path.join(this[slot],staged.temp+'.part')),'Both staging and destination exist');
            // NTFS can preserve the previous destination's creation time on
            // rename. Bind the file ID and every byte across the move first.
            assert.deepEqual(current.split('/').slice(0,2),staged.id.split('/').slice(0,2));
            assert.equal(sha256(readFileSync(file)),pack.digest);
            staged.id=current;
            delete staged.temp;
            this.persist();
        }
        if (current) assert.equal(current,staged?.id,'Unexpected file owner');
        return current;
    }
    relocate(pack,slot,kind) {
        const file=this.file(pack,slot);
        const id=this.owner(pack,slot,file);
        if (id) {
            if (kind==='corrupt') {
                const name=randomUUID()+'.damaged';
                const target=path.join(this.private,name);
                assert(!safe(target));
                pack.quarantine.push({name,id});
                this.persist();
                renameSync(file,target);
            } else {
                assert(['released','lost'].includes(kind));
                assert.equal(sha256(readFileSync(file)),pack.digest);
                unlinkSync(file);
            }
        }
        delete pack.files[slot];
        this.persist();
    }
    read(pack,slot) {
        const file=this.file(pack,slot);
        if (!this.owner(pack,slot,file)) return;
        const bytes=readFileSync(file);
        if (sha256(bytes)!==pack.digest) {
            this.relocate(pack,slot,'corrupt');
            throw new Refusal('file_changed','restore');
        }
        return bytes;
    }
    write(pack,slot,bytes,label) {
        this.check(pack,bytes);
        const file=this.file(pack,slot);
        const current=this.read(pack,slot);
        if (current) {
            assert(current.equals(bytes),'Name collision');
            return;
        }
        const owner=pack.files[slot];
        let staging;
        if (owner?.temp) {
            assert(uuid(owner.temp));
            staging=path.join(this[slot],owner.temp+'.part');
            if (safe(staging)) {
                assert.equal(safe(staging),owner.id);
                assert(readFileSync(staging).equals(bytes),'Partial file changed');
            } else staging=undefined;
        }
        if (!staging) {
            const temp=randomUUID();
            staging=path.join(this[slot],temp+'.part');
            writeFileSync(staging,bytes,{flag:'wx',mode:0o600,flush:true});
            pack.files[slot]={temp,id:safe(staging)};
            this.persist();
        }
        if (slot==='shared') this.fault(label,'before_rename');
        assert(!safe(file),'Name collision');
        renameSync(staging,file);
        assert(this.owner(pack,slot,file));
    }
    async facts(pack,both=true) {
        const source=this.bound(pack);
        const issued=await source.history(true,pack.id);
        if (!issued) {
            assert(!pack.n,'Missing export history');
            return {};
        }
        assert(issued.id===pack.id && issued.cycle===pack.params.channel && issued.contract===pack.params.contract);
        assert.equal(issued.actor,pack.params.principal.actor);
        assert(number(issued.n) && issued.n>0 && number(issued.ack) && /^[a-f0-9]{64}$/.test(issued.digest));
        if (pack.n) {
            assert.equal(issued.n,pack.n);
            assert.equal(issued.ack,pack.ack);
            assert.equal(issued.digest,pack.digest);
        }
        const destination=this.point(pack.params.to);
        const received=both?await destination.history(false,issued.n):null;
        if (received) {
            assert.equal(received.cycle,issued.cycle);
            assert.equal(received.contract,issued.contract);
            assert.equal(received.n,issued.n);
            assert.equal(received.ack,issued.ack);
            assert.equal(received.digest,issued.digest,'Different packet at destination');
            assert.equal(received.actor,destination.principal.actor);
            assert.equal(received.summary?.status,'accepted');
            assert.equal(received.summary.number,issued.n);
        }
        return {issued,received};
    }
    bind(pack,issued) {
        Object.assign(pack,{n:issued.n,ack:issued.ack,digest:issued.digest});
        this.persist();
    }
    async issue(label,from,initial={}) {
        const fresh=!this.record.transfers[label];
        const pack=this.intent(label,from,initial);
        if (!fresh) {
            // A local-only retry must remain possible during a receiver outage.
            const {issued,received}=await this.facts(pack,!initial.sourceOnly);
            if (received) {
                this.bind(pack,issued);
                pack.result=received.summary;
                this.persist();
                return pack;
            }
            pack.recovering=true;
            this.persist();
        }
        const bytes=await this.query(pack,!!pack.n);
        this.fault(label,'after_export');
        const h=this.check(pack,bytes).header;
        const {issued}=await this.facts(pack,false);
        assert(issued && !issued.released && issued.n===h.message_no && issued.ack===h.received_no);
        assert.equal(issued.digest,sha256(bytes));
        this.bind(pack,issued);
        this.write(pack,'private',bytes,label);
        this.write(pack,'shared',bytes,label);
        return pack;
    }
    async restore(pack) {
        const bytes=await this.query(pack,true);
        for (const slot of ['private','shared']) this.write(pack,slot,bytes);
        return bytes;
    }
    async deliver(pack,options={}) {
        this.bound(pack);
        const {received}=await this.facts(pack);
        if (received && !options.repeat) {
            pack.result=received.summary;
            this.persist();
            return received.summary;
        }
        if (pack.stop) throw new Refusal(pack.stop,'stop');
        const {allowed_mode}=options;
        const attempt={allowed_mode};
        pack.attempts.push(attempt);
        this.persist();
        try {
            // A local copy never authorizes disclosure. Recheck even if the
            // packet has not changed since the last unsuccessful attempt.
            const original=await this.query(pack,true);
            let local=this.read(pack,'private');
            if (!local) {
                this.write(pack,'private',original);
                local=this.read(pack,'private');
            }
            assert(original.equals(local));
            let bytes=this.read(pack,'shared');
            if (!bytes) {
                this.write(pack,'shared',original);
                bytes=this.read(pack,'shared');
            }
            assert(original.equals(bytes));
            this.check(pack,bytes);
            options.afterRead?.(this.file(pack));
            const destination=this.point(pack.params.to);
            this.calls.import++;
            const result=await destination.send('import',{message_json:utf8(bytes),allowed_mode});
            const stats=JSON.parse(accepted(result));
            this.fault(options.label,'after_import');
            assert.equal(stats.status,'accepted');
            assert.equal(stats.number,pack.n);
            const evidence=await this.facts(pack);
            assert.deepEqual(evidence.received.summary,stats);
            attempt.status=stats.status;
            pack.result=stats;
            this.persist();
            return stats;
        } catch (e) {
            if (e instanceof Refusal) {
                attempt.code=e.code;
                attempt.action=e.action;
                if (e.action==='stop') pack.stop=e.code;
            }
            this.persist();
            throw e;
        }
    }
    release(pack) {
        for (const slot of ['shared','private']) {
            const f=pack.files[slot];
            if (f?.temp) {
                assert(uuid(f.temp));
                const temp=path.join(this[slot],f.temp+'.part');
                if (safe(temp)) {
                    assert.equal(safe(temp),f.id);
                    unlinkSync(temp);
                }
            }
            if (f) this.relocate(pack,slot,'released');
        }
        for (const {name,id} of pack.quarantine) {
            assert(/^[a-f0-9-]+\.damaged$/.test(name));
            const file=path.join(this.private,name);
            if (safe(file)) {
                assert.equal(safe(file),id);
                unlinkSync(file);
            }
        }
        pack.quarantine=[];
        pack.released=true;
        this.persist();
    }
    async sweep() {
        for (const pack of Object.values(this.record.transfers)) {
            if (pack.released || !pack.n) continue;
            const {issued}=await this.facts(pack,false);
            if (issued.released || issued.closed) this.release(pack);
        }
    }
}
