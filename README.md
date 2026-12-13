# GreyCat AYCEP Hardware Emulator

A static browser activity for the GreyCat workshop. Participants need only a browser and the published link. No account, installation, backend or hardware connection is required.

## Main activity

Assign one badge as Target and the other as Reader. Click Target GP4 and Reader GP5 to connect TX to RX. Connect GND on both badges. In Test UART console, choose the Reader, open its USB port and configure the receiver settings.

The Target starts in UART lab. A repeats the current test. B selects the next test. The tests are 9600 8N1 transmitting A, 38400 7E1 transmitting MEOW with CR/LF, and 115200 8O2 transmitting Now_I_Know_My_UART with CR/LF. Transmissions repeat every two seconds. Selecting a test schedules its first transmission after 500 ms.

MODE cycles through LED pet (1 blink), Reaction (2), Memory (3), UART lab (4), Menu (5). This follows oled-target firmware revision 4f3d7231ed160c9914450e0a4e3da539ffb91fbd, checked on 13 December 2026. The optional screen is absent. Read game instructions and scores by opening Target USB instead of Reader USB.

The main oscilloscope has two signal probes and a shared GND clip. Click a probe button and then a badge pin, or use its pin selector. Connect GND before measuring. It reads the connected net, including UART TX on either badge and signals reaching RX through participant wires. It does not connect or drive that net. Run captures repeated bursts; Single holds the next falling-edge capture. Time/division, Fit, pan, two measurement cursors and VCD export are available. Exact UART edges are recorded from transmission events, independently of USB receiver settings and browser frame rate.

Selecting Reader enters USB/UART bridge mode. MODE leaves the bridge. Reset restarts the selected role, so participants do not need to assign it again. Both roles use the same combined firmware behaviour.

## Other tabs

Flash extraction has fixed Target and Reader roles. Target exposes only the eight U6 flash pins; Reader exposes only its two GPIO headers. Both are already powered and Target RESET starts held. Connect CS# to GP17, DO to GP12, DI to GP15, CLK to GP14, and GND to GND. IO2/IO3 have virtual pull-ups, so leave them and VCC unwired.

Check chip ID, read the default 256 KiB (or the full 16 MiB/custom range), save a binary, then read again and compare the actual bytes. The dump viewer supports offsets and text search. CRC32 and SHA-256 accompany the read. The independent scope can probe either side of the SPI wires and export VCD. Wrong wiring can give a repeatable FFFFFF ID; the reader rejects that ID before extraction. A missing MISO return wire can still leave a valid response visible at the chip's DO pin.

This flash image is synthetic training data, not the real private firmware. The 0x9F ID and 0x03/24-bit-address read commands execute through a bit-level SPI device model at 100 kHz. Larger reads fast-forward after the first 16-byte block; the scope captures that block, rather than pretending the entire accelerated dump happened at real SPI speed. There is no write or erase operation.

GPIO playground controls pin direction, output, pulls, external levels and buttons. Orange and blue waveform channels have independent GPIO selectors. Floating or conflicting inputs are shown as unknown.

UART shortcut skips the wiring and provides the three test waveforms, receiver controls, measurement cursors and CSV/VCD export. Framing ambiguity is intentional: an 8O1 receiver can receive the 8O2 test.

## Source and verification

- badge-model.js implements button debounce, modes, game timing, pet latches, menu behaviour and UART transmission events.
- firmware-lab.js draws badges, connectors, wires and terminal controls.
- badge-runtime.js routes transmissions through connected nets and passes frame bits to the receiver decoder.
- engine.js generates and samples UART frames, resolves GPIO levels and imports/exports waveforms.
- app.js controls the secondary activities.
- scope-engine.js resolves probe voltage from actual simulated nets and references.
- main-scope.js draws the main oscilloscope, probe leads and measurement controls.
- flash-engine.js models the W25Q128JV, electrical nets, SPI command parsing and sample image.
- flash-lab.js supplies the fixed-role flash bench, binary export, dump viewer and independent scope.

Serve this folder with any static HTTP server. No build step is needed. Run `node --test tests/engine.test.cjs tests/badge-model.test.cjs tests/scope-engine.test.cjs tests/flash-engine.test.cjs` for pure behaviour tests. Browser checks require Playwright and Edge: set LAB_URL to the served page, then run `node tests/badges-browser.cjs`, `node tests/scope-browser.cjs` and `node tests/flash-browser.cjs`.

The local make-pack.py helper also regenerates a single-file HTML and source ZIP. Its Wokwi download is a separate older teaching example; Wokwi is not required or used by the participant activity.

## Model boundaries

This is a JavaScript behaviour simulation, not an RP2350 instruction emulator. Generated UART bits are sampled at the selected receiver timing. Settings are not merely compared against an answer. UART error recovery is simplified. Electrical noise, current, damage, clock drift and OLED graphics are not simulated. Flash extraction uses the sample image described above. Browser meow and speech differ from the badge's voice. Game randomness differs between runs and from the MCU.

Progress stays in localStorage in the participant's browser. There are no analytics or data uploads. The actual private firmware source and UF2 are not distributed with this activity.

GreyCat2k267: NUS Greyhats. PCB: hackin7, zeix, sayo. Badge art: greene.
