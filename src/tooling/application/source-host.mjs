import {execFileSync, spawn, spawnSync} from 'node:child_process';
import {createHash, randomUUID} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync} from 'node:fs';
import path from 'node:path';

// Cache compiled classes by their inputs. A failed or concurrent build cannot replace a usable classpath.
export async function sourceClasspath(project, platform, hostVersion, javaHome = process.env.JAVA_HOME) {
    if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(hostVersion)) throw new Error('Expected an exact Java host version');
    if (process.platform === 'win32' && /[')]/.test(project)) throw new Error("Maven Wrapper on Windows requires a project path without apostrophes or closing parentheses.");
    const java = path.join(project, 'java');
    const cache = path.join(project, '.local/java-host');
    for (const directory of [java, path.dirname(cache), cache]) {
        if (directory !== java) mkdirSync(directory, {recursive: true});
        if (realpathSync(directory) !== directory) throw new Error('Expected a physical project directory: ' + directory);
    }
    const env = {...process.env, ...(javaHome && {JAVA_HOME: javaHome})};
    const jdk = javaHome ? path.join(javaHome, 'bin', process.platform === 'win32' ? 'javac.exe' : 'javac') : 'javac';
    const hash = createHash('sha256').update(JSON.stringify([hostVersion, platform, javaHome, process.platform,
        execFileSync(jdk, ['-version'], {encoding: 'utf8', windowsHide: true}).trim()]));
    function include(base, relative) {
        const file = path.join(base, relative);
        if (realpathSync(file) !== file) throw new Error('Expected a physical Java build input: ' + file);
        if (statSync(file).isDirectory()) {
            for (const name of readdirSync(file).sort()) include(base, path.join(relative, name));
        } else {
            hash.update(relative).update('\0').update(createHash('sha256').update(readFileSync(file)).digest());
        }
    }
    for (const file of ['pom.xml', 'mvnw', 'mvnw.cmd', '.mvn']) include(java, file);
    if (existsSync(path.join(java, 'src/main'))) include(java, 'src/main');
    for (const file of ['src/java', 'src/maven/parent.xml', 'src/maven/host-parent.xml', 'src/java-resources/application.yml',
        'src/java-resources/log4j2-tomcat.xml'])
        include(platform, file);
    const key = hash.digest('hex');
    const receipt = path.join(cache, key + '.json');
    function classpath(directory) {
        const classes = path.join(directory, 'classes');
        const libraries = readFileSync(path.join(directory, 'classpath.txt'), 'utf8').trim().split(path.delimiter);
        if (!existsSync(path.join(classes, 'p/App.class')) || libraries.some(file => !path.isAbsolute(file) || !existsSync(file))) return;
        return [classes, ...libraries];
    }
    if (existsSync(receipt)) {
        if (realpathSync(receipt) !== receipt || !statSync(receipt).isFile()) throw new Error('Expected a physical build receipt');
        let name;
        try { name = JSON.parse(readFileSync(receipt, 'utf8')); } catch (error) { if (!(error instanceof SyntaxError)) throw error; }
        const previous = typeof name === 'string' && /^build-[A-Za-z0-9]+$/.test(name) && path.join(cache, name);
        if (previous && existsSync(path.join(previous, 'classpath.txt'))) {
            if (realpathSync(previous) !== previous) throw new Error('Expected a physical classpath directory: ' + previous);
            const ready = classpath(previous);
            if (ready) return ready;
        }
    }
    const work = mkdtempSync(path.join(cache, 'build-'));
    const args = ['-B', '--no-transfer-progress', '-Dtypeser.output=' + path.basename(work),
        '-Dtypeser.package.version=' + hostVersion, 'compile', 'dependency:build-classpath'];
    const tempReceipt = path.join(cache, randomUUID() + '.tmp');
    try {
        console.log('Compiling the TypeSer Java host with Maven Wrapper...');
        const windows = process.platform === 'win32';
        const child = spawn(windows ? path.join(process.env.SystemRoot, 'System32/cmd.exe') : 'sh',
            windows ? ['/d', '/c', 'mvnw.cmd', ...args] : ['mvnw', ...args],
            {cwd: java, env, stdio: 'inherit', windowsHide: true, detached: !windows});
        let interrupted = false;
        const stop = signal => {
            interrupted = true;
            if (!child.pid || child.exitCode !== null || child.signalCode) return;
            if (windows) spawnSync(path.join(process.env.SystemRoot, 'System32/taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'],
                {stdio: 'ignore', windowsHide: true});
            else {
                try { process.kill(-child.pid, signal); } catch (error) { if (error.code !== 'ESRCH') throw error; }
            }
        };
        const interrupt = () => stop('SIGINT');
        const terminate = () => stop('SIGTERM');
        process.once('SIGINT', interrupt);
        process.once('SIGTERM', terminate);
        try {
            const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve); });
            if (interrupted || code !== 0) throw new Error(interrupted ? 'Java compilation interrupted' : 'Maven Wrapper failed: ' + code);
        } finally {
            process.off('SIGINT', interrupt);
            process.off('SIGTERM', terminate);
        }
        const ready = classpath(work);
        if (!ready) throw new Error('Maven did not produce the Java host classpath');
        writeFileSync(tempReceipt, JSON.stringify(path.basename(work)), {flag: 'wx'});
        renameSync(tempReceipt, receipt);
        return ready;
    } catch (error) {
        rmSync(work, {recursive: true, force: true});
        throw error;
    } finally { rmSync(tempReceipt, {force: true}); }
}
