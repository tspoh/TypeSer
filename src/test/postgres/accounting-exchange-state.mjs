import assert from "node:assert/strict"
import {createHash} from "node:crypto"

const primary = ["t_coa","t_sc_types","t_dept","t_doc","t_reg","t_simple"]
const caches = ["a_accounting_account_meta","a_accounting_account_ext_dim"]
const aux = ["t_reg","t_simple"].flatMap(name => ["ed","at0","at1","at2", ...name==="t_reg" ? ["ct"] : []]
    .map(t => name+"$"+t))
const changes = ["t_nodes","t_accounts","t_records","t_subset","t_partial",
    ...primary.map(t=>t+"$chngr"),
    ...["key","packet","channel","peer","visibility","fingerprint","disclosure","departure","audit","settlement",
        "incomplete"].map(t=>"a_exchange_"+t),"ax_exchange_events"]
export function setPeriod(peer) {
    peer.sql(`DO $period$
    DECLARE reg text;
    BEGIN
        FOR reg IN SELECT type_id FROM a_accounting_register_binding ORDER BY type_id LOOP
            CALL a_accounting_set_min_and_max_totals_periods(reg,'2025-01-01','2025-04-01');
        END LOOP;
    END $period$;`)
}

const rows = tables => `SELECT jsonb_build_object(${tables.map(t => {
    const reg = t==="t_reg" || t==="t_simple"
    const raw = `coalesce(jsonb_agg(to_jsonb(r) ORDER BY to_jsonb(r)),'[]')`
    const value = reg ? `a_accounting_with_keys((SELECT type_id FROM a_accounting_register_binding
        WHERE table_name='${t}'),${raw},false)` : raw
    return `'${t}',(SELECT ${value} FROM ${t} r)`
}).join(",\n")});`
const digest = value => createHash("sha256").update(JSON.stringify(value)).digest("hex")

// Include versions, all recipients, packet bytes, accepted numbers and event details.
// Physical splitter ids matter for rollback. Logical comparisons group by actual keys.
export const snapshotSql = rows([...primary,...caches,...aux,...changes])
export function snapshot(peer, step) {
    const state = JSON.parse(peer.sql(snapshotSql))
    console.log(JSON.stringify({peer:peer.label,step,sha256:digest(state),
        channels:state.a_exchange_channel.map(x=>[x.remote_code,x.sent,x.received,x.acknowledged]),
        events:state.ax_exchange_events.length, packets:state.a_exchange_packet.length,
        changes:primary.map(t=>state[t+"$chngr"].length)}))
    if (process.argv.includes("--trace")) console.log("STATE",peer.label,step,JSON.stringify(state))
    return state
}

// Amounts in the fixture fit in integer thousandths. Keep signs and
// debit/credit totals independent, including zero and negative turnovers.
const periods = [1,2,3,4].map(m => "2025-0"+m+"-01T00:00:00")
const present = "3999-11-01T00:00:00"
const base = ref => ref?.slice(0,-4)
const blank = ref => !ref || base(ref)==="00000000-0000-0000-0000-00000000"
const books = () => Object.fromEntries(aux.map(t => [t,new Map()]))
function add(book, key, metric, n) {
    assert(Number.isSafeInteger(n))
    const id = JSON.stringify([...key,metric])
    const value = (book.get(id) ?? 0)+n
    if (value) book.set(id,value)
    else book.delete(id)
}
function units(amount) {
    if (amount===null) return 0
    const n = Math.round(amount*1000)
    assert.equal(n/1000,amount)
    return n
}
function branch(v) {
    if (v===null) return null
    const values = Object.entries(v).filter(([,value]) => value!==null)
    assert(values.length<=1)
    return values[0] ?? ["undefined"]
}

function independently(data) {
    const booksByTable = books()
    const accounts = new Map(data.t_coa.map(row => [row.ref$,row]))
    for (const reg of ["t_reg","t_simple"]) {
        const main = reg==="t_reg"
        for (const row of data[reg]) {
            const month = row.period$.slice(0,7)+"-01T00:00:00"
            assert(periods.includes(month))
            const pair = [month,row.account_dr$,row.account_cr$,row.dept_bal$,row.tag_dr$,row.tag_cr$]
            for (const entry of row["@dimensions"] ?? []) {
                const key = [row.recorder$,row.rn$,row.period$,row.period_adjustment$,
                    main ? entry.side : null,entry.kind,branch(entry.value)]
                add(booksByTable[reg+"$ed"],key,"row",1)
            }
            for (const side of main ? ["_dr","_cr"] : [""]) {
                const credit = main ? side==="_cr" : row.record_type$===1
                const ref = row["account"+side+"$"]
                const account = accounts.get(ref)
                const assignments = account?.ext_dimension_types$ ?? []
                const optional = main ? row["flag_dept"+side+"$"] : row.flag_tag$
                if (main) pair.push(optional)
                if (blank(ref)) continue
                assert(account, "Unknown account "+ref)
                const common = main ? [ref,row.dept_bal$,row["tag"+side+"$"],optional] : [ref,optional]
                const values = []
                for (const n of [1,2]) {
                    const kind = row["ext_kind"+side+n+"$"]
                    const value = branch(row["ext_val"+side+n+"$"])
                    if (n>assignments.length) {
                        assert.equal(kind,null)
                        assert.equal(value,null)
                        continue
                    }
                    assert.equal(kind,assignments[n-1].ext_dimension_type$)
                    values.push(value)
                    const key = [row.recorder$,row.rn$,row.period$,row.period_adjustment$,
                        main ? Number(credit) : null,kind,value]
                    add(booksByTable[reg+"$ed"], key, "row", 1)
                }
                if (!row.active$) continue
                for (const name of ["amount","qty"]) {
                    const resource = main ? name : name+"_s"
                    const col = main && name==="qty" ? name+side : resource
                    const gross = units(row[col+"$"])
                    const signed = credit ? -gross : gross
                    const filtered = values.map((v,i) =>
                        !main || assignments[i][name==="amount" ? "sum_flag$" : "qty_flag$"] ? v : null)
                    const carried = filtered.map((v,i) => assignments[i].turnovers_only$ ? null : v)
                    for (const level of new Set([0,values.length])) {
                        const book = booksByTable[reg+"$at"+level]
                        const balance = [...common,...carried.slice(0,level)]
                        add(book, [month,...common,...filtered.slice(0,level)],
                            resource+(credit ? "_turnover_ct$" : "_turnover_dt$"),gross)
                        add(book, [month,...balance],resource+"_turnover$",signed)
                        for (const period of [...periods,present]) {
                            if (period>month) add(book, [period,...balance],resource+"$",signed)
                        }
                    }
                }
            }
            if (main && row.active$) {
                for (const metric of ["amount$","qty_dr$","qty_cr$"])
                    add(booksByTable.t_reg$ct,pair,metric,units(row[metric]))
            }
        }
    }
    return booksByTable
}

function materialized(data) {
    const result = books()
    for (const t of aux) {
        const main = t.startsWith("t_reg$")
        for (const row of data[t]) {
            if (t.endsWith("$ed")) {
                add(result[t],[row.recorder$,row.rn$,row.period$,row.period_adjustment$,row.correspond$,
                    row.kind$,branch(row.val$)],"row",1)
            } else if (t.endsWith("$ct")) {
                const key = [row.period$,row.account_dr$,row.account_cr$,row.dept_bal$,row.tag_dr$,row.tag_cr$,
                    row.flag_dept_dr$,row.flag_dept_cr$]
                for (const metric of ["amount$","qty_dr$","qty_cr$"])
                    add(result[t],key,metric,units(row[metric]))
            } else {
                const key = [row.period$,row.account$]
                if (main) key.push(row.dept_bal$,row.tag$,row.flag_dept$)
                else key.push(row.flag_tag$)
                for (let i=1;i<=Number(t.at(-1));i++) key.push(branch(row["val"+i+"$"]))
                for (const name of main ? ["amount","qty"] : ["amount_s","qty_s"]) {
                    for (const suffix of ["$","_turnover$","_turnover_dt$","_turnover_ct$"])
                        add(result[t],key,name+suffix,units(row[name+suffix]))
                }
            }
        }
    }
    return result
}

function checkChart(peer, state) {
    const id = peer.ids.t_coa
    const meta = state.a_accounting_account_meta.filter(x=>x.coa_type_id===id)
    const slots = state.a_accounting_account_ext_dim.filter(x=>x.coa_type_id===id)
    assert.equal(meta.length,state.t_coa.length)
    assert.equal(slots.length,state.t_coa.reduce((total,r)=>total+r.ext_dimension_types$.length,0))
    for (const a of state.t_coa) {
        assert.deepEqual(meta.find(x=>x.account_ref===a.ref$),{
            coa_type_id:id,account_ref:a.ref$,parent_ref:blank(a.parent$) ? null : a.parent$,
            code:a.code$,account_type:a.account_type$,off_balance:a.off_balance$,
            ext_dim_count:a.ext_dimension_types$.length,flags:{flag_qty$:a.flag_qty$}
        })
        for (const [i,s] of a.ext_dimension_types$.entries())
            assert.deepEqual(slots.find(x=>x.account_ref===a.ref$ && x.line_no===i+1),{
                coa_type_id:id,account_ref:a.ref$,line_no:i+1,kind_ref:s.ext_dimension_type$,
                turnovers_only:s.turnovers_only$,flags:{sum_flag$:s.sum_flag$,qty_flag$:s.qty_flag$}
            })
    }
}

// Local domain suffixes and predefined UUIDs intentionally differ. Keep
// the full 112-bit prefix of user references, even for identical labels.
function portable(peer, state) {
    const types = new Map(Object.entries(peer.ids).map(([name,id])=>[id,name]))
    const names = new Map()
    for (const table of primary) for (const row of state[table])
        if (row.predefined_name$) names.set(row.ref$,row.predefined_name$)
    return Object.fromEntries(primary.map(table => [table,state[table].map(row =>
        JSON.stringify(row,(key,value) => {
            if (key==="version$") return undefined
            if (key==="type$") {
                const type = types.get(value.length===4 ? "1"+value : value)
                assert(type,"Missing characteristic type "+value)
                return type
            }
            if (typeof value!=="string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value))
                return value
            const domain = types.get("1"+value.slice(-4))
            assert(domain,"Invalid reference "+value)
            return [domain,names.get(value) ?? base(value)]
        })).sort()]))
}

export function verifyLedger(peer,state) {
    checkChart(peer,state)
    const expected = independently(state)
    assert.deepEqual(materialized(state),expected,peer.label+" delta")
    const again = JSON.parse(peer.sql(`BEGIN;
        DO $full$
        DECLARE reg text;
        BEGIN
            FOR reg IN SELECT type_id FROM a_accounting_register_binding ORDER BY type_id LOOP
                CALL a_accounting_recalc_totals(reg);
            END LOOP;
        END $full$;
        ${rows(aux)}
        ROLLBACK;`))
    assert.deepEqual(materialized(again),expected,peer.label+" rebuild")
    return portable(peer,state)
}

export function verifyPair(left, right, step) {
    const a = snapshot(left,step), b = snapshot(right,step)
    assert.deepEqual(verifyLedger(right,b),verifyLedger(left,a),step)
    return [a,b]
}
