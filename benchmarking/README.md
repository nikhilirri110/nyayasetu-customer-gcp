# Benchmarking

This folder holds benchmarks we run against Lisa on real, public case files, so that every accuracy, time and cost claim can be checked and re-run.

## graph-bench: knowledge graph and answer accuracy on a real docket

**Case.** The public NTSB docket HWY18MH010: the March 18, 2018 Uber ATG crash in Tempe, Arizona. It is US government work, so it is in the public domain. No client data is used.

**What it measures.** We ask 14 lawyer-style questions with Lisa's graph set to one of three modes:
- `off`: retrieval only.
- `brief`: a graph summary in the prompt.
- `research`: Lisa researches the graph with tools.

A judge model (Opus) grades every answer against an answer key taken from the NTSB adopted board report. The judge never learns which mode produced the answer. The board report and crash summary are never loaded into the matter.

For each answer we report:
- Score
- Usefulness
- Factual errors
- Pitfalls hit
- Citation validity
- Median and p95 time
- Cost

### Files

| Path | What it is |
|---|---|
| `graph-bench/questions.json` | The 14 questions, answer key facts with report page cites, pitfalls, and the method used to write them |
| `graph-bench/verify-key.py` | Re-checks every answer key fact against the board report text (needs `pdftotext`) |
| `graph-bench/history.jsonl` | One line per graded run: overall numbers by mode |
| `graph-bench/runs/<run>/answers.json` | Every answer, with timings, cost, citations and (from r4) the accuracy check result |
| `graph-bench/runs/<run>/grades.json` | The judge's grade and notes for every answer |
| `graph-bench/runs/<run>/report.md` | The readable report for that run |
| `graph-bench/runs/build-*.json`, `ingest-*.json` | Graph build and document ingest timings and cost |
| `graph-bench/runs/*.log` | Raw run logs |
| `graph-bench/docket/` | The docket PDFs. **Not in git** (77 MB); download them (see below) |

The scripts are in `engine/scripts/bench/` because they use the engine's own code:
- `seed-ntsb.ts`: creates the matter and ingests the docket through the normal path.
- `graph-bench.ts`: build, answer, grade and report.
- `show-graph.ts`: prints the built graph.

### Running it

1. Download the docket from https://data.ntsb.gov/Docket/?NTSBNumber=HWY18MH010 into `benchmarking/graph-bench/docket/`. Keep the original file names; `seed-ntsb.ts` lists the files it loads.
2. Start the local v5 PocketBase. Then, from `engine/`:

```bash
# once: create the matter and ingest the docket (prints the matter id)
COUNTRY_CODE=US npx tsx scripts/bench/seed-ntsb.ts <firm id> <team user id>

# build the knowledge graph (time and cost are recorded)
COUNTRY_CODE=US npx tsx scripts/bench/graph-bench.ts build <matter id>

# answer every question in each mode (resumable: re-run the same command to continue)
COUNTRY_CODE=US npx tsx scripts/bench/graph-bench.ts answer <matter id> --modes off,brief,research --run r5

# grade blind, then write runs/r5/report.md and append to history.jsonl
COUNTRY_CODE=US npx tsx scripts/bench/graph-bench.ts grade r5
COUNTRY_CODE=US npx tsx scripts/bench/graph-bench.ts report r5
```

`--only q01,q02` limits a run to some questions. Answers produced under a model capacity error are retried on resume.

### Results so far (honest summary)

| Run | What changed | off | brief | research | Notes |
|---|---|---|---|---|---|
| r1 | first pass | n/a | n/a | n/a | Not graded; harness shakedown |
| r2 | baseline | 30% | 30% | 46% | Median 36 s / 44 s / 85 s; $0.40 / $0.41 / $0.64 per answer; many factual errors in every mode |
| r3 | retrieval and quote fixes, graph insights | 42% | 54% | 44% | Research mode distorted by 3 placeholder ("test") answers, since fixed |
| r4 | accuracy check on every answer | n/a | n/a | n/a | **Incomplete.** 16 of 42 answers kept (q01 to q06), not graded. The check corrected 0 to 6 statements per answer and marked the rest "Not verified", but cost $1.11 to $9.17 and took 84 to 266 s per answer |

Open items:
1. Finish and grade r4.
2. Bring the accuracy check's cost and time down.
3. Confirm that no wrong statement reaches a lawyer unmarked.

Graph builds:
- Cold build: 641 s, $13.63.
- Warm rebuild: 182 s, $4.88 (282 entities, 420 relations).

## Adding a benchmark

Put each benchmark in its own folder here, using the same layout:
- Questions with a sourced answer key.
- A key-verification script.
- `runs/<id>/` with answers, grades and a report.
- A `history.jsonl`.

Use only public or synthetic case files, never client data.
