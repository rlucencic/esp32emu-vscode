# Changes

## Unreleased

- Data breakpoint requests now report installation errors. Addresses above
  0x7FFFFFFF stay unsigned in disassembly, stack reads and breakpoints.
- Added debugger integration tests for Z80, Motorola 68000, 286, 386 and
  486 data accesses and for SPARC and MIPS instruction stepping.

- sdlemu's desktop emulators (sdlxl, sdlcbm, sdlzx, ... `--debug <port>`):
  the same machines as the boards', tested against sdlxl, sdlcbm, sdlzx,
  sdlgs, sdlste, sdlpc, sdlql, sdlmac3, sdlcoco and sdlarc
  (`test/integration/sdl.test.ts`). An empty `host` lists the one running
  on this computer by its machine's name.
- A session waits (up to two minutes) for a machine whose setup screen is
  open, on a board or in a desktop emulator's window, instead of failing.
- `disk` works: drives are numbered from 1 as the web page numbers them (0,
  the old default, was refused: now it is the first drive too). A desktop
  emulator's web page is on port 8080 (`webPort`).
- The 6809 (the Tandy CoCo): big-endian memory, the stack in words, callers
  found by their JSR, BSR and LBSR.
- The ARM2 (the Acorn Archimedes): callers from R14 and the stack (a BL
  whose condition held), the stack in words, disassembly in words, 26-bit
  addresses in seven digits.
- No callers before address 0 (the x86's far calls showed as `0x-3`).
- The Acorn Electron, the Oric Atmos and Oric-1 and the SAM Coupé, on the
  boards and in sdlelectron, sdloric and sdlcoupe (esp32emu's machines got
  their debugger). The Electron's memory reads in every screen mode, the
  Oric's screen memory takes writes.
- The CoCo's Hitachi 6309: its thread is named 6309 and shows `E`, `F`, `V`
  and `MD`; a 6809 no longer lists them.
- A step on a CPU that runs nothing (a PCW waiting for its boot disk) ends at
  once, between frames, and says why, instead of failing after 60 s. The
  disassembly's rows before address 0 show as nothing there.
- The x86 (esp32pc's IBM PC/XT and PC/AT): linear addresses (CS:IP as the
  CPU forms it), the segment registers, callers found by their near and far
  CALLs, the stack in words. Tested against esp32pc's host build
  (`test/integration/pc.test.ts`).
- Floating-point registers (protocol flag 16: an IEEE single's bits): the
  x86's coprocessor stack ST0-ST7 as numbers, `empty` for empty ones, next
  to its control, status and tag words.

## 0.1.0 (2026-10-18)

The first version.

- Debugs the programs in esp32emu's machines (Atari 800XL/130XE, Commodore
  64/128 and their drives, ZX Spectrum, Amstrad CPC, MSX, Apple IIGS, Atari
  STE, Macintosh) on the MaTouch ESP32-S3 and the M5Stack Tab5, or in the
  machines' desktop builds.
- Breakpoints on source lines, labels and addresses, with conditions, hit
  counts and log messages; steps that run through interrupts and over calls
  with inline parameters; registers and flags; the stack; memory; the
  disassembly with source lines.
- Loads .prg, .xex, .tap, AMSDOS, MSX BLOAD, ELF and raw programs, types
  RUN for Commodore BASIC programs, uploads disk images to the board.
- Symbols from ld65 (.dbg), sjasmplus (.sld), ELF with DWARF 2-5, and label
  files of most assemblers.
- The machine's screen in a panel; typing on the machine's keyboard.
