// Reserve the public and protected bundle deployment check until its fixtures are available.
throw new Error("DEFERRED: public/protected deployment fixtures require a reviewed neutral entry and a local committed publication baseline; no deployment is run");
void (async () => {
    const assert = require("node:assert/strict")
    const childProcess = require("node:child_process")
    const fs = require("node:fs")
    const http = require("node:http")
    const path = require("node:path")
    const zlib = require("node:zlib")

    const repositoryRoot = path.resolve(__dirname, "../..")
    const applicationRoot = path.join(repositoryRoot, ".local", "public-deployment-fixture")
    const viteConfig = path.join(repositoryRoot, "vite.config.ts")
    const viteCli = path.join(repositoryRoot, "node_modules", "vite", "bin", "vite.js")
    const uploads = new Map()
    const publicId = 16180
    const protectedId = 16190
    for (const id of [publicId, protectedId]) {
        assert.equal(
            fs.existsSync(path.join(repositoryRoot, ".local/build", String(id))),
            false,
            `Refusing to replace existing build output for ${id}`,
        )
    }

    const server = http.createServer((request, response) => {
        const url = new URL(request.url, "http://127.0.0.1")
        const id = Number(url.searchParams.get("id"))
        if (request.method === "GET" && url.pathname === "/api/root/deploy-state") {
            response.setHeader("Content-Type", "application/json")
            response.end(JSON.stringify({pg_version: "1", public_main: id === publicId,
                environment: 'fixture', database: 'fixture', application: id === publicId ? 'public' : 'protected',
                entry_point_id: id, schema: 'public', site_id: 1, request_mode: id === publicId ? 'www' : 'dev'}))
            return
        }
        if (request.method === "POST" && url.pathname === "/api/root/deploy-js") {
            const chunks = []
            request.on("data", chunk => chunks.push(Buffer.from(chunk)))
            request.on("end", () => {
                uploads.set(id, Buffer.concat(chunks))
                response.end("Ok")
            })
            return
        }
        response.statusCode = 404
        response.end("Not Found")
    })

    await new Promise((resolve, reject) => {
        server.once("error", reject)
        server.listen(0, "localhost", resolve)
    })
    const address = server.address()
    assert.ok(address && typeof address === "object")
    fs.mkdirSync(path.join(repositoryRoot, '.local/build'), {recursive: true})
    const fixtureDirectory = fs.mkdtempSync(path.join(repositoryRoot, '.local/build', 'registry-test-'))
    const fixtureFile = path.join(fixtureDirectory, 'typeser-demo-apps.json')
    fs.writeFileSync(fixtureFile, JSON.stringify({version: 1,
        environments: {fixture: {database: 'fixture', authoringProfile: 'fixture', authoringPort: address.port,
            runtimeProfile: null, runtimePort: null, rootOrigin: null}},
        schemas: {public: {name: 'fixture', sourcePath: '.local/public-deployment-fixture', localNumber: 1, targets: {fixture: {authOrigin: null}}}},
        assets: {}, applications: Object.fromEntries([['public', publicId, 'www'], ['protected', protectedId, 'dev']].map(([key, id, mode]) =>
            [key, {name: key, schema: 'public', sourcePath: '.local/public-deployment-fixture', siteId: 1, requestMode: mode,
                authoring: {start: false, publish: false}, actions: ['publish'], groups: [], prepare: [], assets: {publicDir: '.local/public-deployment-fixture/public', shared: null},
                targets: {fixture: {entryPointId: id, origin: null, profiles: ['fixture']}}}]))}))

    const build = id => new Promise((resolve, reject) => {
        const child = childProcess.spawn(process.execPath, [viteCli, "build", "--config", viteConfig], {
            cwd: applicationRoot,
            env: {...process.env, TYPESER_PUBLISH: '1', TYPESER_APPS_FILE: fixtureFile, TYPESER_ENVIRONMENT: 'fixture', TYPESER_APPLICATION: id === publicId ? 'public' : 'protected'},
            stdio: ["ignore", "pipe", "pipe"],
        })
        const stdout = []
        const stderr = []
        child.stdout.on("data", chunk => stdout.push(Buffer.from(chunk)))
        child.stderr.on("data", chunk => stderr.push(Buffer.from(chunk)))
        child.once("error", reject)
        child.once("exit", code => {
            if (code === 0) resolve()
            else reject(new Error(`Vite build ${id} failed (${code})\n${Buffer.concat(stdout)}\n${Buffer.concat(stderr)}`))
        })
    })

    const decodeUpload = id => {
        const body = uploads.get(id)
        assert.ok(body, `Missing upload for ${id}`)
        assert.equal(body.subarray(0, 4).toString("ascii"), "R1B1")
        const manifestLength = body.readUInt32BE(4)
        const manifest = JSON.parse(body.subarray(8, 8 + manifestLength).toString("utf8"))
        assert.equal(manifest.version, 3)
        assert.equal(manifest.git_sha, childProcess.execFileSync('git', ['rev-parse', 'HEAD'], {cwd:repositoryRoot, encoding:'utf8'}).trim())
        assert.equal(manifest.pg_version, "1")
        let offset = 8 + manifestLength
        const files = new Map()
        for (const file of manifest.files) {
            files.set(file.name, {manifest: file, data: body.subarray(offset, offset + file.size)})
            offset += file.size
        }
        assert.equal(offset, body.length)
        return files
    }

    try {
        await build(publicId)
        const publicFiles = decodeUpload(publicId)
        const publicIndex = publicFiles.get("/index.html")
        assert.ok(publicIndex)
        const publicHtml = zlib.gunzipSync(publicIndex.data).toString("utf8")
        const publicMainMatch = publicHtml.match(/<script[^>]+src="\/(main-[^"]+\.mjs)"/)
        assert.ok(publicMainMatch, "Public index.html must directly load main-*.mjs")
        assert.ok(publicFiles.has("/" + publicMainMatch[1]))
        assert.equal(publicFiles.get("/" + publicMainMatch[1]).manifest.secret, false)
        assert.equal([...publicFiles.values()].some(file => file.manifest.secret), false)
        assert.equal([...publicFiles.keys()].some(name => name.includes("launcher-")), false)
        assert.equal(publicFiles.has("/-main.mjs"), false)

        await build(protectedId)
        const protectedFiles = decodeUpload(protectedId)
        const protectedIndex = protectedFiles.get("/index.html")
        assert.ok(protectedIndex)
        const protectedHtml = zlib.gunzipSync(protectedIndex.data).toString("utf8")
        assert.match(protectedHtml, /<script[^>]+src="\/launcher-[^"]+\.js"/)
        assert.equal(protectedFiles.get("/-main.mjs")?.manifest.secret, true)
        assert.deepEqual(
            [...protectedFiles.values()].filter(file => file.manifest.secret).map(file => file.manifest.name),
            ["/-main.mjs"],
        )
        console.log("Public/protected deployment build integration passed")
    } finally {
        await new Promise(resolve => server.close(resolve))
        for (const id of [publicId, protectedId]) {
            const buildDirectory = path.join(repositoryRoot, ".local/build", String(id))
            assert.ok(buildDirectory.startsWith(path.join(repositoryRoot, ".local/build") + path.sep))
            fs.rmSync(buildDirectory, {recursive: true, force: true})
        }
        assert.ok(fixtureDirectory.startsWith(path.join(repositoryRoot, '.local/build') + path.sep))
        fs.rmSync(fixtureDirectory, {recursive: true, force: true})
    }
})().catch(error => {
    console.error(error)
    process.exitCode = 1
})
