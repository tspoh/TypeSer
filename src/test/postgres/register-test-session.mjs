import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';

// The standard libpq environment selects the server. Only this disposable database is accepted.
export function session() {
    const child = spawn('psql', ['-X', '-qAtw', '-v', 'ON_ERROR_STOP=1', '-d', 'register_auxiliary_verification'],
        {stdio: ['pipe','pipe','pipe'], windowsHide: true});
    let pending;
    let errors = '';
    let ended;
    child.stderr.setEncoding('utf8').on('data', chunk => { errors += chunk; });
    function fail(error) {
        ended = error;
        pending?.reject(error);
        pending = undefined;
    }
    child.on('error', fail);
    child.on('close', code => fail(new Error(errors || 'psql closed with ' + code)));
    createInterface({input: child.stdout}).on('line', line => {
        if (!pending) return;
        if (line === 'register_command_end') {
            const command = pending;
            pending = undefined;
            command.resolve(command.lines.join('\n'));
        } else pending.lines.push(line);
    });
    return {
        sql(statement) {
            if (ended) return Promise.reject(ended);
            assert.ok(!pending, 'One command at a time per connection');
            return new Promise((resolve, reject) => {
                pending = {lines: [], resolve, reject};
                child.stdin.write(statement + '\n\\echo register_command_end\n');
            });
        },
        close() { child.stdin.end(); },
    };
}
