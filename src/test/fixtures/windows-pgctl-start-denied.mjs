import childProcess from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import path from 'node:path';

// Exercise the packaged launcher with pg_ctl start denied, and inspect its real workers before shutdown.
function installChecks() {
    const execFile = childProcess.execFileSync;
    for (const method of ['spawn', 'spawnSync', 'execFileSync']) {
        const launch = childProcess[method];
        childProcess[method] = function (file, args, ...options) {
            if (path.basename(file).toLowerCase() === 'pg_ctl.exe') {
                if (args?.includes('start')) throw new Error('pg_ctl: could not open process token: error code 5');
                if (args?.[0] === 'kill' && args[1] === 'INT' && process.env.TYPESER_TEST_CONSOLE_PROBE) {
                    try {
                        process.stdout.write(execFile('python', [process.env.TYPESER_TEST_CONSOLE_PROBE, args[2], String(process.pid)], {windowsHide: true}));
                    } catch (error) {
                        console.error(error.message);
                        process.exitCode = 1;
                    }
                }
            }
            return launch.call(this, file, args, ...options);
        };
    }
    syncBuiltinESMExports();
}
installChecks();
