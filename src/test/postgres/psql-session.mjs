import {spawn} from "node:child_process"
import {createInterface} from "node:readline"
import {once} from "node:events"

export function connection(extraArgs = [], env = process.env) {
    const child = spawn(process.env.PSQL ?? "psql",["-XwqAt","-v","ON_ERROR_STOP=1",...extraArgs],{windowsHide:true,env})
    const exit = once(child,"exit")
    const stream = createInterface({input:child.stdout})[Symbol.asyncIterator]()
    let error = ""
    child.stderr.setEncoding("utf8").on("data",s=>{ error+=s })
    return {
        async query(sql) {
            child.stdin.write(sql+"\n\\echo typeser_query_end\n")
            const lines=[]
            for (;;) {
                const {value,done}=await stream.next()
                if (done) throw Error(error)
                if (value==="typeser_query_end") return lines.join("\n")
                lines.push(value)
            }
        },
        async close() {
            if (!child.stdin.destroyed) child.stdin.end()
            await exit
        },
    }
}
