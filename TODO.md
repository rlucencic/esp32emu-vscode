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
