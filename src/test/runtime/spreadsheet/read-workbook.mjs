import assert from "node:assert/strict"
import {inflateRawSync} from "node:zlib"

export function readWorkbook(bytes){
    const entries=new Map()
    for(let pos=0;bytes.readUInt32LE(pos)===0x04034b50;){
        const size=bytes.readUInt32LE(pos+18),len=bytes.readUInt16LE(pos+26),name=bytes.subarray(pos+30,pos+30+len).toString()
        const start=pos+30+len+bytes.readUInt16LE(pos+28),payload=bytes.subarray(start,start+size)
        const data=bytes.readUInt16LE(pos+8)===8?inflateRawSync(payload):payload
        assert.equal(data.length,bytes.readUInt32LE(pos+22))
        entries.set(name,data);pos=start+size
    }
    return entries
}
