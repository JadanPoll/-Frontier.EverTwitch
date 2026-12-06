# Continuous autonomous stubbing, reverse engineering and fuzzing — research landscape

Initial survey, 2026-12-04. Existing README explicitly names continuous stubbing, reverse engineering and fuzzing. Restrict experiments to owned, synthetic or explicitly authorized targets; focus on behavioral recovery and reliability, not exploitation.

## 1. Research, working implementations and knowledge ecosystems

| Source | What to investigate |
|---|---|
| [Ghidra](https://github.com/NationalSecurityAgency/ghidra) | P-code lifting, decompilation and headless analysis. |
| [angr](https://github.com/angr/angr) | Symbolic analysis and modeled external calls. |
| [AFL++](https://github.com/AFLplusplus/AFLplusplus) | Coverage-guided testing. |
| [LibAFL](https://github.com/AFLplusplus/LibAFL) | Composable fuzzing infrastructure. |
| [OSS-Fuzz](https://github.com/google/oss-fuzz) | Continuous fuzzing of participating open-source projects. |
| [FuzzTest](https://github.com/google/fuzztest) | Property-based testing and fuzzing. |
| [Frida](https://frida.re/) | Runtime observation on authorized test programs. |

These are research entry points, not claims that every implementation has been inspected or reproduced. Pin versions and read primary sources before relying on specific results.

## 2. Investigation possibility landscape

| Territory | Generative question |
|---|---|
| Stub fidelity | Can a stub learned from observed calls preserve an owned program's behavior on inputs it has never seen? |
| State | How can we distinguish a function returning a constant from one whose output depends on hidden session state? |
| Recovery | Can an analysis pipeline automatically find the first external dependency that prevents an owned binary from running in a test harness? |
| Feedback | When does a new test reveal a missing behavior in the stub rather than an actual defect in the program? |
| Continuous testing | How can a long-running test system prioritize novel behavior without flooding the developer with duplicate failures? |
| Representation | Which recovered calling conventions and data layouts can be reused across binary versions? |

## 3. First discriminating experiment

Use a small self-authored library with source withheld from the analysis stage. Recover a stateful dependency contract, substitute a stub, and compare observable behavior against the original on held-out call sequences. Preserve discrepancies and provenance.

## 4. How to extend this research

Start from existing functioning implementations and concrete phenomena. Follow [Operational2](https://github.com/JadanPoll/FKEN.REA_CaseStudies/blob/main/Operational2.md), [Operational2B](https://github.com/JadanPoll/FKEN.REA_CaseStudies/blob/main/Operational2B.md) and [Operation2Bminor](https://github.com/JadanPoll/FKEN.REA_CaseStudies/blob/main/Operation2Bminor.md). Record evidence, assumptions, failed alternatives and reproducible artifacts. Questions should be recognizable as belonging to this project, non-obvious and curiosity-generating; do not turn the survey into a generic topic inventory. No experiments have been executed as part of this initial survey.

## 5. Live semantic execution heatmaps

[LiveHeatmap](LiveHeatmap/) — play a game while actual source coverage updates, then extend the observation and display pipeline to arbitrary authorized native executables. Distinguish frequency, coverage, execution time, and inferred semantic role. The first native C/gcov prototype is tested; binary-only dynamic instrumentation and semantic classification are research directions.
