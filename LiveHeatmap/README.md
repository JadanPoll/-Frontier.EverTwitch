# Live execution heatmap

Original inspiration: [video](https://www.youtube.com/watch?v=o0gOALTvkcc) and the proposed game/source visualization. The video was not accessible to the research tool; the functional intent comes from the user's description.

## Run the real prototype

Prerequisites: a local desktop/Linux environment with Python 3, GCC and matching gcov (tested with GCC 14.2.0 on Linux x86-64). No Python dependencies. From this folder:

```sh
python3 serve.py --self-test
python3 serve.py
```

Open http://localhost:8765/ on the same machine. Arrow keys/buttons move the player; collect the star; Play produces repeated idle frames. Reset resets the game, not coverage. Restart the server for a fresh coverage run. This is a local native process, not a GitHub Pages/iPad-only demo.

## Run it with Twitch chat

This turns the prototype into a small audience challenge: chat collectively steers the game toward **80% cumulative executable-line coverage**. The stream operator runs the local server and keeps its page open in the broadcast scene. Each accepted chat message is one key (`w`, `a`, `s`, `d`, or `r`); inputs are put in a bounded FIFO queue and run one at a time. A viewer can submit at most one accepted input every 750 ms. The on-screen feed and queue count show which inputs were accepted. The game reset key leaves coverage intact.

Twitch setup, once per app:

1. Register a Twitch developer application as a **Public** client and set its OAuth redirect URL to exactly `http://localhost:8765/`.
2. Start the server and open `http://localhost:8765/` (use `localhost`, not `127.0.0.1`, for the OAuth redirect).
3. Enter the app's Client ID, choose whether this computer should retain the refresh token, and select **Connect**. Authorize the `user:read:chat` scope as the channel account whose chat will control the game.
4. Add this page to the stream scene. Viewers type a single key character into Twitch chat.

The browser uses Twitch EventSub WebSockets for `channel.chat.message`; no Twitch client secret is placed in the page. If refresh-token retention is enabled, the refresh token is stored in this browser's local storage so the local stream page can reconnect after a reload. **Disconnect** removes it. Keep the page open in the broadcast machine; its local Python server owns the game process and cumulative gcov data. Restarting that server starts a new coverage run. This first Twitch slice targets the included self-authored C game and measures line coverage, not branch coverage or an arbitrary Twitch game.

The executable is built in a temporary directory with GCC --coverage -O0 -g. At each game step it dumps real counters and resets in-memory counters; the next dump merges into the cumulative gcda file. The server reads gcov JSON after the dump acknowledgement and computes deltas. No fabricated trace, sampling or manually incremented coverage counters. The browser is only a controller and viewer. All files are local; server binds to loopback. The deliberately slow snapshot approach is useful for a small turn-based game, not a production 60 FPS tracer.

Hue labels are explicit for this game: render red, input green, allocation/reset blue, other purple. Darkness is log-normalized hit frequency, not coverage percentage or time consumed. Grey means a mapped executable line has zero observed hits; non-executable lines remain neutral; partial blocks are marked. Last-tick mode separates recent execution from previously observed code. A blocked movement or skipped input may stay cold even if its surrounding conditional was evaluated. A busy request can drop an input; there is no hidden retry. Trace data contains source line/count/delta/function/partial; exact source-line counting semantics belong to gcov, not instruction-level tracing.

## Evidence

On a Linux x86-64 container with GCC 14.2.0, the native self-test passed: 96 loop-body writes per idle frame (96, 192, 288 cumulatively), no movement branch hits until the right key, allocation once on initial reset and twice after explicit reset, score/pickup branch after the intended route. The HTTP integration returned actual source, native game state and counter delta 96. The viewer script parses; actual interactive browser rendering and frame-rate/overhead on target hardware were not tested.

## From source to an arbitrary executable

| Available evidence | Practical method | What the viewer can honestly show |
|---|---|---|
| Rebuildable C/C++ source | GCC gcov; LLVM source-based coverage | Instrumented source lines/regions and branch counts, subject to optimizer/mapping semantics. |
| Native executable with symbols/debug metadata | Frida Stalker block events or DynamoRIO client; address → DWARF/PDB mapping | Basic-block hit counts projected onto source locations if matching source is available. Not exact source-language execution counts. |
| Stripped native executable | DBI, static disassembly and module-relative addresses | Assembly/block heatmap, coverage of discovered executable blocks and inferred function labels. Original source lines cannot be reliably recovered. |
| High-throughput native execution | Sampling (perf), hardware branch trace where supported | Sample counts or reconstructed paths under platform-specific constraints; sampling is not exact hit counting. |
| Managed runtime | Python tracing, JVM instrumentation, runtime-specific agents | Language-specific line/bytecode events where available. |

Restrict dynamic analysis to small self-authored, open-source or explicitly authorized targets. No debugger/protection bypass. Native platform, instruction set, process permissions, JITs, child processes, multiple threads, shared libraries and missing symbols change what is feasible. A universal binary tool is not established.

## Closest precedents

| Project | Relevance |
|---|---|
| [heartrate](https://github.com/alexmojaki/heartrate) | Direct precedent for real-time source execution visualization in Python. |
| [DMCE](https://github.com/PatrikAAberg/dmce) | C/C++ source tracing and heatmaps. |
| [GCC runtime coverage](https://gcc.gnu.org/onlinedocs/gcc/Gcov-and-Optimization.html) | Dump/reset counters for live native source instrumentation. |
| [Frida Stalker](https://frida.re/docs/stalker/) · [API](https://frida.re/docs/javascript-api/) | Block execution events (block), not compilation events (compile), are the relevant frequency source. Compilation events can establish discovery/coverage but are not hit counts. |
| [DynamoRIO](https://github.com/DynamoRIO/dynamorio) | Native DBI; drcov for covered block sets, bbbuf for block traces; a counting client is needed for exact per-block frequency. |
| [Lighthouse](https://github.com/gaasedelen/lighthouse) | Code-coverage explorer that overlays binary coverage; useful existing static/dynamic joining and run-set comparison. |
| [Dragon Dance](https://github.com/0ffffffffh/dragondance) | Ghidra binary-coverage visualization. |
| [bncov](https://github.com/ForAllSecure/bncov) | Coverage heatmaps across multiple traces; distinguish trace frequency from execution frequency. |
| [Code Pulse](https://code-pulse.com/) | Real-time coverage visualization precedent. |
| [Ghidra](https://github.com/NationalSecurityAgency/ghidra) | Static disassembly, recovered function boundaries, imports and cross-references. |

## Research direction: turn activity into discoverable semantics

Separate observation and inference. Record events by module build ID/hash, module-relative offset, time window, thread and count. Keep executed/not-observed, current rate, cumulative frequency, share of hits, and measured time separate. Map source locations with matching debug metadata; where unavailable show disassembly. Grey means no observed execution within the capture scope, not unreachable. Mark missing events, unsupported regions and unknown denominator separately.

For semantic hue, first use known symbol/API boundaries and explicit labels. For stripped programs, compare controlled action windows: idle vs movement vs menu vs scene transition. Join static call graph, imported graphics/input/allocation APIs, debug names and differential activity. Treat correlation as a hypothesis, not proof of meaning. Rendering often includes math/memory/input; allow unknown and multi-label rather than force every function into a category. This complements the [reverse engineering taxonomy](https://github.com/JadanPoll/Research.Reverse_Engineering_Research_And_Taxonomy): static structure proposes function roles, runtime behavior can corroborate or falsify them.

| Question | Discriminating experiment |
|---|---|
| Can we follow a native program without rebuilding it? | Instrument the same game compiled normally, with and without symbols. Compare block counts to a reference workload. |
| Can we identify input code independently of names? | Randomize movement and idle windows; compare differential hits, held-out input and known ground truth. |
| Can we capture frequency without making the game unusable? | Compare uninstrumented frame timing, block instrumentation, sampled mode and batched counter publishing. Measure overhead and missed events. |
| Can activity reveal the relevant subset for a behavior? | Compare traces of collect vs move vs idle; retain common rendering baseline and rank newly active blocks. |
| Can an agent use the map to understand a large executable faster? | Compare time to locate and explain a behavior with/without static/dynamic overlay; score correctness using held-out tasks, not how many labels were generated. |

Next: use one real DBI backend for the same native game with compiler coverage disabled; normalize block addresses and compare against known source/behavior. Only then expand to real games, threads, shared libraries and interactive decompiler views. No arbitrary-binary backend or semantic classifier implemented yet.
