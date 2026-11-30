// Run named npm scripts concurrently and stop their child processes when interrupted.
import {spawn, spawnSync} from "node:child_process"
import {readFile} from "node:fs/promises"

// Usage: npm run run-parallel -- start-js-test,start-js-auth
async function runParallel() {
    const names = process.argv.slice(2).join(" ").split(",").map(name => name.trim())
    if (!names.length || names.some(name => !/^[a-zA-Z0-9_][a-zA-Z0-9_.:-]*$/.test(name))) {
        throw new Error("Usage: npm run run-parallel -- script1,script2 (names may contain letters, digits, _, ., :, -)")
    }

    const {scripts = {}} = JSON.parse(await readFile("package.json", "utf8"))
    for (const name of names) {
        if (!Object.hasOwn(scripts, name)) throw new Error(`Unknown package.json script: ${name}`)
        if (name === "run-parallel") throw new Error("run-parallel cannot launch itself")
    }

    const windows = process.platform === "win32"
    const npmPath = process.env.npm_execpath
    const children = new Set()
    const stop = signal => {
        process.exitCode = signal === "SIGINT" ? 130 : 143
        for (const child of children) {
            if (!child.pid) continue
            if (windows) {
                spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], {stdio: "ignore", windowsHide: true})
            } else {
                try {
                    process.kill(-child.pid, signal)
                } catch (error) {
                    if (error.code !== "ESRCH") console.error(error.message)
                }
            }
        }
    }
    const interrupt = () => stop("SIGINT")
    const terminate = () => stop("SIGTERM")
    process.on("SIGINT", interrupt)
    process.on("SIGTERM", terminate)

    try {
        await Promise.all([...new Set(names)].map(name => new Promise(resolve => {
            const child = spawn(npmPath ? process.execPath : "npm", npmPath ? [npmPath, "run", name] : ["run", name], {
                stdio: "inherit",
                shell: windows && !npmPath,
                detached: !windows,
                windowsHide: true,
            })
            children.add(child)
            child.on("error", error => {
                console.error(`[${name}] ${error.message}`)
                process.exitCode ||= 1
            })
            child.on("close", (code, signal) => {
                children.delete(child)
                if (code !== 0) {
                    console.error(`[${name}] exited with ${signal ?? code}`)
                    process.exitCode ||= code || 1
                }
                resolve()
            })
        })))
    } finally {
        process.off("SIGINT", interrupt)
        process.off("SIGTERM", terminate)
    }
}

runParallel().catch(error => {
    console.error(error.message)
    process.exitCode = 1
})
