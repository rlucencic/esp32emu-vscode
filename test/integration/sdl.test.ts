/*
 * The debug adapter against sdlemu's desktop emulators (sdlxl, sdlcoco,
 * sdlarc, sdlelectron, sdloric, sdlcoupe, sdlpcw): the same machines as the
 * boards', in a window (here SDL's offscreen one), the debugger on --debug
 * <port>. Each runs when its build (../<name>/build/<name>, or $SDLXL,
 * $SDLCOCO, ...) and its ROMs ($SDLEMU_HOME or ~/sdlemu: xl/roms,
 * coco/roms, ...; the PCW needs none) are there.
 */
import * as assert from 'assert';
import { ChildProcess, spawn } from 'child_process';
import * as fs from 'fs';
import * as net from 'net';
import * as os from 'os';
import * as path from 'path';
import { DebugClient } from '@vscode/debugadapter-testsupport';
import { DebugProtocol } from '@vscode/debugprotocol';

const root = path.join(__dirname, '..', '..', '..');
const adapter = path.join(root, 'out', 'src', 'adapter.js');
const fixtures = path.join(root, 'test', 'fixtures');
const home = process.env.SDLEMU_HOME ?? path.join(os.homedir(), 'sdlemu');

function build(name: string): string {
    return process.env[name.toUpperCase()] ?? path.join(root, '..', name, 'build', name);
}

/* (folder undefined: a machine without ROMs) */
function available(name: string, folder?: string): boolean {
    return fs.existsSync(build(name)) && (folder === undefined || fs.existsSync(path.join(home, folder, 'roms')));
}

interface Machine {
    process: ChildProcess;
    data: string;
}

/* The emulator with its own data folder (the ROMs copied) and settings, no window, no sound */
function startSdl(name: string, folder: string | undefined, port: number, extra: string[] = []): Promise<Machine> {
    const scratch = fs.mkdtempSync(path.join(os.tmpdir(), `${name}-`));
    const data = path.join(scratch, 'data');
    fs.mkdirSync(data);
    if (folder !== undefined) {
        fs.cpSync(path.join(home, folder, 'roms'), path.join(data, folder, 'roms'), { recursive: true });
    }
    fs.mkdirSync(path.join(scratch, 'config'));
    const args = ['--no-sound', '--no-stdin', '-p', '0', '-w', '0', '--data', data, '--debug', String(port), ...extra];
    const p = spawn(build(name), args, {
        stdio: ['ignore', 'ignore', 'pipe'],
        env: { ...process.env, XDG_CONFIG_HOME: path.join(scratch, 'config'), SDL_VIDEO_DRIVER: 'offscreen' },
    });
    return new Promise((resolve, reject) => {
        p.stderr?.on('data', (d: Buffer) => {
            if (d.toString().includes('debugger on')) {
                resolve({ process: p, data: scratch });
            }
        });
        p.on('error', reject);
        p.on('exit', (c) => reject(new Error(`${name} exited (${c})`)));
        setTimeout(() => reject(new Error(`${name}: no debugger`)), 10000);
    });
}

function stopSdl(m: Machine | undefined): void {
    if (m) {
        m.process.kill();
        fs.rmSync(m.data, { recursive: true, force: true });
    }
}

async function top(dc: DebugClient): Promise<DebugProtocol.StackFrame[]> {
    return (await dc.stackTraceRequest({ threadId: 1 })).body.stackFrames;
}

async function launch(dc: DebugClient, args: Record<string, unknown>): Promise<DebugProtocol.StoppedEvent> {
    const [, , stopped] = await Promise.all([
        dc.configurationSequence(),
        dc.launch({ host: '127.0.0.1', stopOnEntry: true, ...args } as DebugProtocol.LaunchRequestArguments),
        dc.waitForEvent('stopped', 60000),
    ]);
    return stopped as DebugProtocol.StoppedEvent;
}

/* Attach and pause: the stop */
async function attach(dc: DebugClient, port: number): Promise<DebugProtocol.StoppedEvent> {
    await dc.initializeRequest();
    await dc.attachRequest({ host: '127.0.0.1', port, stopOnEntry: true } as DebugProtocol.AttachRequestArguments);
    const [, stopped] = await Promise.all([dc.configurationDoneRequest(), dc.waitForEvent('stopped', 10000)]);
    return stopped as DebugProtocol.StoppedEvent;
}

/* A function breakpoint, then on to it */
async function runTo(dc: DebugClient, name: string): Promise<DebugProtocol.StoppedEvent> {
    const set = await dc.setFunctionBreakpointsRequest({ breakpoints: [{ name }] });
    assert.ok(set.body.breakpoints[0].verified, `no label ${name}`);
    const [ev] = await Promise.all([dc.waitForEvent('stopped', 10000), dc.continueRequest({ threadId: 1 })]);
    return ev as DebugProtocol.StoppedEvent;
}

async function evaluate(dc: DebugClient, expression: string): Promise<string> {
    return (await dc.evaluateRequest({ expression, context: 'watch' })).body.result;
}

async function registers(dc: DebugClient): Promise<{ scope: number; vars: DebugProtocol.Variable[] }> {
    const frames = await top(dc);
    const scopes = (await dc.scopesRequest({ frameId: frames[0].id })).body.scopes;
    const vars = (await dc.variablesRequest({ variablesReference: scopes[0].variablesReference })).body.variables;
    const stack = (await dc.variablesRequest({ variablesReference: scopes[1].variablesReference })).body.variables;
    return { scope: scopes[0].variablesReference, vars: [...vars, ...stack.map((s) => ({ ...s, name: 'stack ' + s.name }))] };
}

/* Ports: the Atari's from base, the CoCo's base + 20 and + 25, the Archimedes's base + 21, the
 * Electron's + 22, the Oric's + 23, the Coupé's + 24, the PCW's + 26
 */
const base = 21000 + Math.floor(Math.random() * 2000);
let nextPort = base;

(available('sdlxl', 'xl') ? describe : describe.skip)('sdlxl (the Atari 800XL on SDL)', function () {
    this.timeout(90000);
    let machine: Machine | undefined;
    let dc: DebugClient;

    beforeEach(async () => {
        dc = new DebugClient('node', adapter, 'esp32emu');
        await dc.start();
    });
    afterEach(async () => {
        await dc.stop();
        stopSdl(machine);
        machine = undefined;
    });

    it('waits for the machine to start from its setup screen', async () => {
        const port = nextPort++;
        const consolePort = nextPort++;
        machine = await startSdl('sdlxl', 'xl', port, ['-p', String(consolePort)]);
        await dc.initializeRequest();
        const waiting = dc.waitForEvent('output', 10000);
        const attached = dc.attachRequest({ host: '127.0.0.1', port, stopOnEntry: true } as DebugProtocol.AttachRequestArguments);
        assert.match((await waiting).body.output, /waiting for it to start/);
        /* The setup screen's Start: its console's click on the button (the screen laid out 1024 x 600) */
        await new Promise<void>((resolve, reject) => {
            const s = net.createConnection({ host: '127.0.0.1', port: consolePort }, () => {
                s.end('t 902 554\n', () => resolve());
            });
            s.on('error', reject);
        });
        await attached;
        const [, stopped] = await Promise.all([dc.configurationDoneRequest(), dc.waitForEvent('stopped', 10000)]);
        assert.strictEqual(stopped.body.reason, 'pause');
        const th = await dc.threadsRequest();
        assert.deepStrictEqual(th.body.threads.map((t) => t.name), ['6502']);
    });

    it('launches an XEX with its source lines, uploads a disk to its web page', async () => {
        const port = nextPort++;
        const webPort = nextPort++;
        machine = await startSdl('sdlxl', 'xl', port, ['--start', '-w', String(webPort)]);
        const disk = path.join(machine.data, 'blank.atr');
        const atr = Buffer.alloc(16 + 720 * 128);
        atr.set([0x96, 0x02, 0x80, 0x16, 0x80, 0x00]);         /* 720 sectors of 128 bytes */
        fs.writeFileSync(disk, atr);
        const outputs: string[] = [];
        dc.on('output', (e) => outputs.push(e.body.output));
        const ev = await launch(dc, { port, program: path.join(fixtures, 'hello.xex'), resetFrames: 100,
                                      disk: { file: disk }, webPort });
        assert.strictEqual(ev.body.reason, 'entry');
        assert.ok(outputs.some((o) => o.startsWith('Uploading blank.atr')), outputs.join(''));
        assert.ok(fs.existsSync(path.join(machine.data, 'data', 'xl', 'blank.atr')), 'the disk in the data folder');
        let f = await top(dc);
        assert.strictEqual(f[0].line, 5);
        await dc.setBreakpointsRequest({ source: { path: path.join(fixtures, 'hello.s') }, breakpoints: [{ line: 13 }] });
        await Promise.all([dc.waitForEvent('stopped'), dc.continueRequest({ threadId: 1 })]);
        f = await top(dc);
        assert.strictEqual(f[0].line, 13);
        assert.strictEqual(f[1].line, 7, 'the caller');
        const s = await dc.customRequest('esp32emu.screen');
        assert.strictEqual(s.body.machine, 'Atari 800XL');
    });
});

(available('sdlcoco', 'coco') ? describe : describe.skip)('sdlcoco (the 6809 on SDL)', function () {
    this.timeout(60000);
    let machine: Machine | undefined;
    let dc: DebugClient;
    const port = base + 20;

    before(async () => {
        machine = await startSdl('sdlcoco', 'coco', port, ['--start']);
    });
    after(() => stopSdl(machine));
    beforeEach(async () => {
        dc = new DebugClient('node', adapter, 'esp32emu');
        await dc.start();
    });
    afterEach(() => dc.stop());

    it('is big-endian, shows the stack in words and finds the callers', async () => {
        /* start: LDS #$3F00, ORCC #$50, JSR outer, BRA *; outer: BSR inner, RTS; inner: LDA #1, RTS */
        const code = [0x10, 0xCE, 0x3F, 0x00, 0x1A, 0x50, 0xBD, 0x30, 0x0D, 0x20, 0xFE, 0x12, 0x12,
                      0x8D, 0x03, 0x39, 0x12, 0x12, 0x86, 0x01, 0x39];
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coco-'));
        fs.writeFileSync(path.join(dir, 'calls.bin'), Buffer.from(code));
        fs.writeFileSync(path.join(dir, 'calls.lbl'), 'start = $3000\nouter = $300D\ninner = $3012\n');
        try {
            const ev = await launch(dc, { port, program: path.join(dir, 'calls.bin'), loadAddress: '$3000',
                                          reset: false });
            assert.strictEqual(ev.body.reason, 'entry');
            assert.deepStrictEqual((await dc.threadsRequest()).body.threads.map((t) => t.name), ['6809']);
            assert.ok(!(await registers(dc)).vars.some((v) => v.name === 'MD'), 'no 6309 registers on a 6809');
            assert.match(await evaluate(dc, 'w[$3006]'), /^\$BD30 /, 'JSR $300D: BD 30 0D, big-endian');
            const stop = await runTo(dc, 'inner');
            assert.strictEqual(stop.body.reason, 'breakpoint');
            const f = await top(dc);
            assert.deepStrictEqual(f.slice(0, 3).map((x) => x.name), ['inner', 'outer (caller)', 'start+6 (caller)']);
            const { vars } = await registers(dc);
            const s = vars.find((v) => v.name === 'S');
            assert.strictEqual(s?.value, '$3EFC');
            const row = vars.find((v) => v.name === 'stack $3EFC');
            assert.match(row?.value ?? '', /^\$300F/, 'a word per row: the return address');
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});

(available('sdlarc', 'arc') ? describe : describe.skip)('sdlarc (the ARM2 on SDL)', function () {
    this.timeout(60000);
    let machine: Machine | undefined;
    let dc: DebugClient;
    const port = base + 21;

    before(async () => {
        machine = await startSdl('sdlarc', 'arc', port, ['--start']);
    });
    after(() => stopSdl(machine));
    beforeEach(async () => {
        dc = new DebugClient('node', adapter, 'esp32emu');
        await dc.start();
    });
    afterEach(() => dc.stop());

    it('finds callers from R14 and the stack, disassembles in words', async () => {
        /* In physical RAM (SVC mode): start: ADD R13, PC, #$800; BL outer; B *; outer: STMFD R13!, {R14};
         * BL inner; LDMFD R13!, {PC}; inner: MOV R0, #1; MOV PC, R14
         */
        const at = 0x2100000;
        const words = [0xE28FDC08, 0xEB000000, 0xEAFFFFFE, 0xE92D4000, 0xEB000000, 0xE8BD8000, 0xE3A00001, 0xE1A0F00E];
        const code = Buffer.alloc(words.length * 4);
        words.forEach((w, i) => code.writeUInt32LE(w, i * 4));
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arc-'));
        fs.writeFileSync(path.join(dir, 'calls.bin'), code);
        const label = (name: string, offset: number) => `${name} = $${(at + offset).toString(16)}\n`;
        fs.writeFileSync(path.join(dir, 'calls.lbl'), label('start', 0) + label('outer', 12) + label('inner', 24));
        try {
            /* (after the reset, for RISC OS to map the RAM: the ROM is everywhere at first) */
            const ev = await launch(dc, { port, program: path.join(dir, 'calls.bin'), loadAddress: at, resetFrames: 150 });
            assert.strictEqual(ev.body.reason, 'entry');
            /* Supervisor mode, IRQ and FIQ off: physical RAM, no interrupts */
            const { scope } = await registers(dc);
            await dc.setVariableRequest({ variablesReference: scope, name: 'Mode', value: '3' });
            await dc.setVariableRequest({ variablesReference: scope, name: 'PSR', value: '3' });
            await runTo(dc, 'inner');
            const f = await top(dc);
            assert.deepStrictEqual(f.slice(0, 3).map((x) => x.name), ['inner', 'outer+4 (caller)', 'start+4 (caller)']);
            const { vars } = await registers(dc);
            const sp = Number('0x' + (vars.find((v) => v.name === 'R13')?.value ?? '').slice(1, 9));
            const row = vars.find((v) => v.name === `stack $${sp.toString(16).toUpperCase()}`);
            assert.ok(row, 'a long per row from R13');
            assert.strictEqual(Number('0x' + row.value.slice(1, 9)) & 0x03FFFFFC, at + 8, 'the saved R14');
            const dis = await dc.send('disassemble', { memoryReference: f[0].instructionPointerReference,
                                                       instructionOffset: -4, instructionCount: 8 });
            const addrs = dis.body.instructions.map((i: DebugProtocol.DisassembledInstruction) => parseInt(i.address, 16));
            assert.strictEqual(addrs[4], at + 24);
            assert.ok(addrs.every((a: number) => a % 4 === 0), addrs.map((a: number) => a.toString(16)).join(' '));
            /* Steps, the PC without the PSR's bits (I and F set): MOV R0, #1; MOV PC, R14 back into outer */
            for (const want of ['inner+4', 'outer+8']) {
                await Promise.all([dc.waitForEvent('stopped', 10000),
                                   dc.nextRequest({ threadId: 1, granularity: 'instruction' })]);
                assert.strictEqual((await top(dc))[0].name, want);
            }
            assert.strictEqual(await evaluate(dc, 'R0'), '$01 (1)');
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});

(available('sdlcoco', 'coco') ? describe : describe.skip)('sdlcoco with the Hitachi 6309', function () {
    this.timeout(60000);
    let machine: Machine | undefined;
    let dc: DebugClient;
    const port = base + 25;

    before(async () => {
        machine = await startSdl('sdlcoco', 'coco', port, ['--start', '--choice', 'CPU=1']);
    });
    after(() => stopSdl(machine));
    beforeEach(async () => {
        dc = new DebugClient('node', adapter, 'esp32emu');
        await dc.start();
    });
    afterEach(() => dc.stop());

    it('names the 6309 and shows its registers', async () => {
        await attach(dc, port);
        assert.deepStrictEqual((await dc.threadsRequest()).body.threads.map((t) => t.name), ['6309']);
        const names = (await registers(dc)).vars.map((v) => v.name);
        for (const r of ['E', 'F', 'V', 'MD', 'CC', 'S']) {
            assert.ok(names.includes(r), `${r} in ${names}`);
        }
        await Promise.all([dc.waitForEvent('stopped', 10000), dc.nextRequest({ threadId: 1, granularity: 'instruction' })]);
    });
});

(available('sdlelectron', 'electron') ? describe : describe.skip)('sdlelectron (the Acorn Electron)', function () {
    this.timeout(60000);
    let machine: Machine | undefined;
    let dc: DebugClient;
    const port = base + 22;

    before(async () => {
        machine = await startSdl('sdlelectron', 'electron', port, ['--start']);
    });
    after(() => stopSdl(machine));
    beforeEach(async () => {
        dc = new DebugClient('node', adapter, 'esp32emu');
        await dc.start();
    });
    afterEach(() => dc.stop());

    it('reads and disassembles RAM that mode 0 reaches only through the ULA', async () => {
        /* start: LDA #22, JSR OSWRCH, LDA #0, JSR OSWRCH (MODE 0); loop: JMP loop */
        const code = [0xA9, 0x16, 0x20, 0xEE, 0xFF, 0xA9, 0x00, 0x20, 0xEE, 0xFF, 0x4C, 0x0A, 0x20];
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'elk-'));
        fs.writeFileSync(path.join(dir, 'mode0.bin'), Buffer.from(code));
        fs.writeFileSync(path.join(dir, 'mode0.lbl'), 'start = $2000\nloop = $200A\n');
        try {
            const ev = await launch(dc, { port, program: path.join(dir, 'mode0.bin'), loadAddress: '$2000',
                                          resetFrames: 100 });
            assert.strictEqual(ev.body.reason, 'entry');
            assert.strictEqual((await dc.customRequest('esp32emu.screen')).body.machine, 'Acorn Electron');
            await runTo(dc, 'loop');
            assert.strictEqual(await evaluate(dc, '[$2000]'), '$A9 (169)', 'RAM in mode 0, not $FF');
            const dis = await dc.send('disassemble', { memoryReference: '0x2000', instructionCount: 3 });
            const text = dis.body.instructions.map((i: DebugProtocol.DisassembledInstruction) => i.instruction);
            assert.match(text[0], /^LDA #\$16/);
            assert.match(text[1], /^JSR \$FFEE/);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
});

(available('sdloric', 'oric') ? describe : describe.skip)('sdloric (the Oric Atmos)', function () {
    this.timeout(60000);
    let machine: Machine | undefined;
    let dc: DebugClient;
    const port = base + 23;

    before(async () => {
        machine = await startSdl('sdloric', 'oric', port, ['--start']);
    });
    after(() => stopSdl(machine));
    beforeEach(async () => {
        dc = new DebugClient('node', adapter, 'esp32emu');
        await dc.start();
    });
    afterEach(() => dc.stop());

    it('pauses, steps and writes into the screen memory', async () => {
        await attach(dc, port);
        assert.strictEqual((await dc.customRequest('esp32emu.screen')).body.machine, 'Oric Atmos');
        /* $BB80: the text screen's first cell (written through the bus callback, not a page) */
        await dc.send('writeMemory', { memoryReference: '0xbb80', data: Buffer.from([0x41]).toString('base64') });
        assert.strictEqual(await evaluate(dc, '[$BB80]'), '$41 (65)');
        const [ev] = await Promise.all([dc.waitForEvent('stopped', 10000),
                                        dc.nextRequest({ threadId: 1, granularity: 'instruction' })]);
        assert.strictEqual(ev.body.reason, 'step');
    });
});

(available('sdlcoupe', 'coupe') ? describe : describe.skip)('sdlcoupe (the SAM Coupé)', function () {
    this.timeout(60000);
    let machine: Machine | undefined;
    let dc: DebugClient;
    const port = base + 24;

    before(async () => {
        machine = await startSdl('sdlcoupe', 'coupe', port, ['--start']);
    });
    after(() => stopSdl(machine));
    beforeEach(async () => {
        dc = new DebugClient('node', adapter, 'esp32emu');
        await dc.start();
    });
    afterEach(() => dc.stop());

    it('pauses, shows the Z80 and steps', async () => {
        await attach(dc, port);
        assert.deepStrictEqual((await dc.threadsRequest()).body.threads.map((t) => t.name), ['Z80']);
        assert.strictEqual((await dc.customRequest('esp32emu.screen')).body.machine, 'SAM Coupé');
        const names = (await registers(dc)).vars.map((v) => v.name);
        assert.ok(names.includes('IFF1') && names.includes("HL'"), names.join(' '));
        const [ev] = await Promise.all([dc.waitForEvent('stopped', 10000),
                                        dc.nextRequest({ threadId: 1, granularity: 'instruction' })]);
        assert.strictEqual(ev.body.reason, 'step');
    });
});

(available('sdlpcw') ? describe : describe.skip)('sdlpcw (the Amstrad PCW, no boot disk)', function () {
    this.timeout(60000);
    let machine: Machine | undefined;
    let dc: DebugClient;
    const port = base + 26;

    before(async () => {
        machine = await startSdl('sdlpcw', undefined, port, ['--start']);
    });
    after(() => stopSdl(machine));
    beforeEach(async () => {
        dc = new DebugClient('node', adapter, 'esp32emu');
        await dc.start();
    });
    afterEach(() => dc.stop());

    it('ends a step at once while the machine holds the Z80', async () => {
        await attach(dc, port);
        const outputs: string[] = [];
        dc.on('output', (e) => outputs.push(e.body.output));
        const started = Date.now();
        const [ev] = await Promise.all([dc.waitForEvent('stopped', 10000), dc.nextRequest({ threadId: 1 })]);
        assert.ok(Date.now() - started < 5000, `the step took ${Date.now() - started} ms`);
        assert.strictEqual(ev.body.reason, 'pause');
        assert.ok(outputs.some((o) => o.includes('ran no instruction')), outputs.join(''));
    });
});

(available('sdlste', 'st') ? describe : describe.skip)('Atari ST data breakpoints', function () {
    this.timeout(30000);
    it('stops after a long write across pages and a word read, ignoring nearby accesses', async () => {
        const port = 20500 + Math.floor(Math.random() * 400);
        const machine = await startSdl('sdlste', 'st', port, ['--start']);
        const dc = new DebugClient('node', adapter, 'esp32emu');
        try {
            await dc.start();
            await attach(dc, port);
            const { scope } = await registers(dc);
            // MOVE.L #$12345678,$30fe.W / MOVE.W $3104.W,D0 / MOVE.W $3100.W,D0 / BRA.S *
            const code = Buffer.from('21fc1234567830fe303831043038310060fe', 'hex');
            await dc.send('writeMemory', { memoryReference: '0x2000', data: code.toString('base64') });
            for (const [name, value] of [['SR', '0x2700'], ['PC', '0x2000']]) {
                await dc.setVariableRequest({ variablesReference: scope, name, value });
            }
            const info = await dc.send('dataBreakpointInfo', { name: '0x3101' });
            assert.strictEqual(info.body.dataId, '0:0x3101');
            const set = await dc.send('setDataBreakpoints', {
                breakpoints: [{ dataId: info.body.dataId, accessType: 'readWrite' }] });
            assert.ok(set.body.breakpoints[0].verified);
            for (const pc of ['0x2008', '0x2010']) {
                const [stop] = await Promise.all([dc.waitForEvent('stopped', 5000),
                    dc.continueRequest({ threadId: 1 })]);
                assert.strictEqual(stop.body.reason, 'data breakpoint');
                assert.strictEqual((await top(dc))[0].instructionPointerReference, pc);
                const read = await dc.send('readMemory', { memoryReference: '0x3101', count: 1 });
                assert.strictEqual(Buffer.from(read.body.data, 'base64')[0], 0x78);
            }
            await dc.disconnectRequest({});
        } finally {
            stopSdl(machine);
            await dc.stop();
        }
    });
});

for (const [name, folder, status] of [['sdlsun', 'sun', 'PSR'], ['sdlsgi', 'sgi', 'SR']]) {
    (available(name, folder) ? describe : describe.skip)(name + ' instruction debugging', function () {
        this.timeout(30000);
        it('reads the current and next PC, disassembles and steps a delay-slot CPU', async () => {
            const port = base + (folder === 'sun' ? 30 : 31);
            const machine = await startSdl(name, folder, port, ['--start', '--choice', 'Network=0']);
            const dc = new DebugClient('node', adapter, 'esp32emu');
            try {
                await dc.start();
                await attach(dc, port);
                const { vars } = await registers(dc);
                for (const reg of ['PC', 'nPC', status]) {
                    assert.ok(vars.some(v => v.name === reg), reg);
                }
                const pc = (await top(dc))[0].instructionPointerReference!;
                const dis = await dc.send('disassemble', { memoryReference: pc, instructionCount: 2 });
                const ins = dis.body.instructions as DebugProtocol.DisassembledInstruction[];
                assert.strictEqual(Number(ins[0].address), Number(pc));
                assert.strictEqual(Number(ins[1].address), Number(pc) + 4);
                const [stop] = await Promise.all([dc.waitForEvent('stopped', 5000),
                    dc.stepInRequest({ threadId: 1, granularity: 'instruction' })]);
                assert.strictEqual(stop.body.reason, 'step');
                await dc.disconnectRequest({});
            } finally {
                stopSdl(machine);
                await dc.stop();
            }
        });
    });
}
