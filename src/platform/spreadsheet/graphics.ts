import {checkPictureSource} from "./picture-source"
interface QRLibrary {
    create(text: string, options: {errorCorrectionLevel: "M"}): {modules: {size: number; get(row: number, column: number): number | boolean}}
}

export async function loadQR(): Promise<QRLibrary> {
    try {
        // The spreadsheet already renders its own SVG and PNG from the matrix.
        const {default: library} = await import("qrcode/lib/core/qrcode.js" as string)
        if (typeof library?.create === "function") return library
    } catch (cause) {
        throw new Error("Install the optional 'qrcode' package to render QR codes in spreadsheet documents.", {cause})
    }
    throw new Error("Install the optional 'qrcode' package to render QR codes in spreadsheet documents.")
}
import {crc32} from "./zip"
import type {Drawing} from "./schema"

function vector(width:number,height:number,bars:string){return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+width+' '+height+'"><path fill="white" d="M0 0h'+width+'v'+height+'H0z"/><path fill="black" d="'+bars+'"/></svg>'}
function ean(code:string){
    if(!/^\d{12,13}$/.test(code))throw Error('EAN-13 requires 12 or 13 digits')
    const digits=Array.from(code,Number),check=(10-digits.slice(0,12).reduce((n,d,i)=>n+d*(i%2?3:1),0)%10)%10
    if(digits.length===13&&digits[12]!==check)throw Error('Invalid EAN-13 check digit')
    digits[12]=check
    const left='0001101 0011001 0010011 0111101 0100011 0110001 0101111 0111011 0110111 0001011'.split(' ')
    const parity='LLLLLL LLGLGG LLGGLG LLGGGL LGLLGG LGGLLG LGGGLL LGLGLG LGLGGL LGGLGL'.split(' ')[digits[0]]
    const inverted=(s:string)=>Array.from(s,c=>c==='1'?'0':'1').join('')
    return '101'+digits.slice(1,7).map((d,i)=>parity[i]==='L'?left[d]:Array.from(inverted(left[d])).reverse().join('')).join('')+'01010'+digits.slice(7).map(d=>inverted(left[d])).join('')+'101'
}
function code128(code:string){
    if(!/^[ -~]+$/.test(code))throw Error('Code 128 B requires printable ASCII')
    const patterns=('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112').split(' ')
    const values=Array.from(code,c=>c.charCodeAt(0)-32)
    const sum=values.reduce((s,v,i)=>s+v*(i+1),104)
    return [104,...values,sum%103,106].map(v=>Array.from(patterns[v],(n,i)=>(i%2?'0':'1').repeat(+n)).join('')).join('')
}
/** Native OOXML viewers accept PNG for marks in both browser and server-generated workbooks. */
export async function rasterMark(item:Drawing):Promise<Uint8Array|undefined>{
    if(item.kind==='picture'||(!item.source&&(item.kind==='qr'||item.kind==='barcode')))return
    let width:number,height:number,black:(x:number,y:number)=>boolean
    if(item.kind==='qr'){
        const matrix=(await loadQR()).create(item.source!,{errorCorrectionLevel:'M'}).modules
        width=height=(matrix.size+8)*4
        black=(x,y)=>{const col=Math.floor(x/4)-4,row=Math.floor(y/4)-4;return col>=0&&row>=0&&col<matrix.size&&row<matrix.size&&!!matrix.get(row,col)}
    }else if(item.kind==='barcode'){
        const bits=item.barcode==='ean13'?ean(item.source!):code128(item.source!)
        width=(bits.length+20)*3;height=135;black=x=>bits[Math.floor(x/3)-10]==='1'
    }else{
        width=Math.max(2,Math.min(2048,Math.ceil(item.anchor.width_mm*8)))
        height=Math.max(2,Math.min(2048,Math.ceil(item.anchor.height_mm*8)))
        black=item.kind==='line'?(x,y)=>Math.abs(y-(height-1)*x/(width-1))<1:(x,y)=>x===0||y===0||x===width-1||y===height-1
    }
    const pixels=new Uint8Array((width+1)*height)
    for(let row=0;row<height;row++)for(let col=0;col<width;col++)pixels[row*(width+1)+1+col]=black(col,row)?0:255
    const deflated=new Blob([pixels]).stream().pipeThrough(new CompressionStream('deflate'))
    const compressed=new Uint8Array(await new Response(deflated).arrayBuffer())
    function chunk(tag:string,payload:Uint8Array){
        const out=new Uint8Array(payload.length+12),view=new DataView(out.buffer)
        view.setUint32(0,payload.length);out.set(new TextEncoder().encode(tag),4);out.set(payload,8)
        view.setUint32(out.length-4,crc32(out.subarray(4,out.length-4)));return out
    }
    const info=new Uint8Array(13),view=new DataView(info.buffer)
    view.setUint32(0,width);view.setUint32(4,height);info[8]=8
    const parts=[new Uint8Array([137,80,78,71,13,10,26,10]),chunk('IHDR',info),chunk('IDAT',compressed),chunk('IEND',new Uint8Array())]
    const out=new Uint8Array(parts.reduce((sum,part)=>sum+part.length,0))
    let pos=0;for(const part of parts){out.set(part,pos);pos+=part.length}return out
}
export function drawingSource(item:Drawing, qrLibrary?: QRLibrary):string{
    if(item.kind==='picture')return checkPictureSource(item.source??'')
    let svg=''
    if(item.kind==='qr'&&item.source){
        if (!qrLibrary) throw new Error("QR renderer was not loaded")
        const qr=qrLibrary.create(item.source,{errorCorrectionLevel:'M'}),n=qr.modules.size
        let path='';for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(qr.modules.get(r,c))path+='M'+(c+4)+' '+(r+4)+'h1v1h-1z'
        svg=vector(n+8,n+8,path)
    }else if(item.kind==='barcode'&&item.source){
        const bits=item.barcode==='ean13'?ean(item.source):code128(item.source)
        svg=vector(bits.length+20,45,Array.from(bits,(b,i)=>b==='1'?'M'+(i+10)+' 0h1v45h-1z':'').join(''))
    }else if(item.kind==='line'||item.kind==='rectangle'){
        svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="none"><path fill="none" stroke="black" vector-effect="non-scaling-stroke" d="'+(item.kind==='line'?'M0 0L100 100':'M0 0H100V100H0Z')+'"/></svg>'
    }
    return svg?'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg):''
}
