const crcTable=Array.from({length:256},(_,n)=>{for(let bit=0;bit<8;bit++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0})
export function crc32(bytes:Uint8Array){
    let value=0xffffffff
    for(const byte of bytes)value=crcTable[(value^byte)&255]^(value>>>8)
    return (value^0xffffffff)>>>0
}
/** ZIP local headers and the central directory use the same sizes and CRC. */
export async function zipFiles(files:Map<string,string|Uint8Array>):Promise<ArrayBuffer> {
    const utf=new TextEncoder(),chunks:Uint8Array[]=[];let length=0
    const add=(v:Uint8Array)=>{chunks.push(v);length+=v.length}
    const header=(size:number,fields:[number,number,number][])=>{const data=new Uint8Array(size),v=new DataView(data.buffer);for(const [pos,n,bytes] of fields)bytes===2?v.setUint16(pos,n,true):v.setUint32(pos,n,true);return data}
    const dir:Uint8Array[]=[]
    for(const [path,content] of files){
        const name=utf.encode(path),bytes=typeof content==='string'?utf.encode(content):content
        const crc=crc32(bytes)
        const compressed=await new Response(new Blob([new Uint8Array(bytes)]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()
        const useDeflate=compressed.byteLength<bytes.byteLength
        const data=useDeflate?new Uint8Array(compressed):bytes
        const method=useDeflate?8:0, off=length,n=bytes.length
        add(header(30,[[0,0x04034b50,4],[4,20,2],[6,2048,2],[8,method,2],[12,33,2],[14,crc,4],[18,data.length,4],[22,n,4],[26,name.length,2]]));add(name);add(data)
        dir.push(header(46,[[0,0x02014b50,4],[4,20,2],[6,20,2],[8,2048,2],[10,method,2],[14,33,2],[16,crc,4],[20,data.length,4],[24,n,4],[28,name.length,2],[42,off,4]]),name)
    }
    const start=length;for(const c of dir)add(c)
    add(header(22,[[0,0x06054b50,4],[8,files.size,2],[10,files.size,2],[12,length-start,4],[16,start,4]]))
    const result=new Uint8Array(length);let pos=0;for(const c of chunks){result.set(c,pos);pos+=c.length}return result.buffer
}
