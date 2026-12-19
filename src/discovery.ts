/*
 * Boards on the network: the machines announce their debugger over mDNS
 * as _esp32emu._tcp (TXT machine=...). The desktop builds on this computer
 * (sdlxl --debug 6502, xl_host with XL_DEBUG=6502) don't: their port is
 * asked instead.
 */
import { Bonjour } from 'bonjour-service';
import { Connection } from './connection';

export interface Board {
    name: string;           /* "Atari 800XL debugger" */
    machine: string;
    host: string;           /* atari-xl.local, or an address */
    address?: string;
    port: number;
}

export function findBoards(timeoutMs = 2500): Promise<Board[]> {
    return new Promise((resolve) => {
        const bonjour = new Bonjour();
        const found = new Map<string, Board>();
        const browser = bonjour.find({ type: 'esp32emu', protocol: 'tcp' }, (s) => {
            const address = s.addresses?.find((a) => /^\d+\.\d+\.\d+\.\d+$/.test(a)) ?? s.addresses?.[0];
            const host = s.host ? s.host.replace(/\.$/, '') : address ?? '';
            const txt = (s.txt ?? {}) as Record<string, string>;
            found.set(`${host}:${s.port}`, {
                name: s.name,
                machine: txt.machine ?? s.name.replace(/ debugger$/, ''),
                host,
                address,
                port: s.port,
            });
        });
        setTimeout(() => {
            browser.stop();
            bonjour.destroy();
            resolve([...found.values()].sort((a, b) => a.machine.localeCompare(b.machine)));
        }, timeoutMs);
    });
}

/* The machine a desktop build runs on 127.0.0.1:port; undefined: none there
 * (or none started yet: name "")
 */
export async function probeLocal(port: number, timeoutMs = 1000): Promise<{ machine: string } | undefined> {
    const conn = new Connection();
    conn.timeoutMs = timeoutMs;
    try {
        await conn.connect('127.0.0.1', port, timeoutMs);
        const h = await conn.hello();
        return { machine: h.machine ?? '' };
    } catch {
        return undefined;
    } finally {
        conn.close();
    }
}
