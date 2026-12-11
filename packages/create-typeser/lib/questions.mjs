import {createInterface} from 'node:readline';
import {Writable} from 'node:stream';

export function questions() {
    let hidden = false;
    const terminal = Boolean(process.stdin.isTTY);
    const display = process.stdout.isTTY ? process.stdout : process.stderr;
    const output = new Writable({write(chunk, encoding, callback) {
        if (hidden) callback();
        else display.write(chunk, encoding, callback);
    }});
    const rl = createInterface({input: process.stdin, output, terminal, historySize: 0, crlfDelay: Infinity});
    rl.once('SIGINT', () => rl.close());
    const lines = rl[Symbol.asyncIterator]();
    return {
        async ask(label, fallback = '', {secret = false, allowEmpty = false, check = value => value} = {}) {
            for (;;) {
                hidden = secret;
                display.write(label + (fallback ? ' [' + fallback + ']' : '') + ': ');
                const answer = await lines.next();
                if (secret && terminal) display.write('\n');
                hidden = false;
                if (answer.done) throw new Error('Setup cancelled before all answers were entered.');
                const value = secret ? answer.value : answer.value.trim() || fallback;
                try {
                    if (!value && !allowEmpty) throw new Error('Enter a value.');
                    return check(value);
                } catch (error) {
                    if (!terminal) throw error;
                    console.error(error.message);
                }
            }
        },
        yesNo(prompt) {
            return this.ask(prompt, 'N', {check: answer => {
                if (!/^(y(es)?|no?)$/i.test(answer)) throw new Error('Enter y or n.');
                return /^y/i.test(answer);
            }});
        },
        confirm(label) {
            return this.yesNo('Include ' + label + '? (y/N)');
        },
        close() { rl.close(); },
    };
}
