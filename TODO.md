# esp32emu-vscode roadmap

Proposed work in priority order. See [Development](README.md#development) for the current project.

1. **Preserve Atari XEX load order and INITAD semantics.** Done (2026-12-20):
   `src/loaders/program.ts` now records ordered `steps` (`segment` / `init`),
   `src/session.ts` executes each `INITAD` stage in file order via a synthetic
   6502 return address + temporary breakpoint before loading subsequent
   segments, and `test/unit/loaders.test.ts` covers multi-stage `INITAD` +
   `RUNAD` ordering. Also added `sparc` and `mips` architecture support.

2. **Design data breakpoints with the shared debugger.** Done (2026-12-20):
   added `"watchpoints":true` capability in `hello`, `wps <cpu> [r|w|rw:addr[:len]...]`
   command, and `"reason":"watchpoint"` stop in `esp32emu/components/emudbg`
   with `m6502` guest-only read/write watchpoint maps (zero-cost NULL check
   when no watchpoints are installed; verified in `dbg_test.c`, 953/953
   checks) and wired DAP `dataBreakpointInfoRequest` /
   `setDataBreakpointsRequest` in `esp32emu-vscode`.

3. **Test watchpoints across CPU families.** Done on the host. The demo Z80
   checks reads and writes to the interrupt stack, the Atari ST checks a
   long write spanning two pages, and the 286, 386 and 486 check the high
   byte of a return address. The Sun and SGI tests cover registers,
   disassembly and single stepping.

4. **Physical verification remains open.** Compare those stops with board
   firmware and measure the cost of running with no watchpoints installed.
