import * as assert from 'assert';
import { armCondition, isLocalHost } from '../../src/session';

describe('session', () => {
    it('tests ARM conditions on the flags a BL saved', () => {
        const N = 8, Z = 4, C = 2, V = 1;
        assert.ok(armCondition(0xE, 0), 'AL');
        assert.ok(!armCondition(0xF, N | Z | C | V), 'NV');
        assert.ok(armCondition(0x0, Z) && !armCondition(0x0, 0), 'EQ');
        assert.ok(armCondition(0x1, 0) && !armCondition(0x1, Z), 'NE');
        assert.ok(armCondition(0x6, V) && !armCondition(0x6, N | Z | C), 'VS');
        assert.ok(armCondition(0x8, C) && !armCondition(0x8, C | Z), 'HI');
        assert.ok(armCondition(0x9, Z) && !armCondition(0x9, C), 'LS');
        assert.ok(armCondition(0xA, N | V) && !armCondition(0xA, N), 'GE');
        assert.ok(armCondition(0xB, V) && !armCondition(0xB, 0), 'LT');
        assert.ok(armCondition(0xC, 0) && !armCondition(0xC, Z), 'GT');
        assert.ok(armCondition(0xD, Z) && armCondition(0xD, N) && !armCondition(0xD, N | V), 'LE');
    });

    it('knows this computer (the sdl builds, the host builds) from a board', () => {
        for (const h of [undefined, '', '127.0.0.1', '127.0.1.1', 'localhost', 'LocalHost', '::1', '[::1]']) {
            assert.ok(isLocalHost(h), String(h));
        }
        for (const h of ['atari-xl.local', '192.168.1.40', 'commodore.local', '10.127.0.1']) {
            assert.ok(!isLocalHost(h), h);
        }
    });
});
