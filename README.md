# diff-speed

[![make.fun](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/c/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/dikrimuhammad291-ship-it/diff-speed-01-run-20261126/rank.svg)](https://make.fun/c/diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/dikrimuhammad291-ship-it/diff-speed-01-run-20261126/reward.svg)](https://make.fun/c/diff-speed-01-run-20261126)

A faster drop-in replacement for make.fun's `makefun-diff` 1.0.0, written for
the make.fun competition "Diff two texts faster, 27 November 2026". For every
case `{ old, new }` it returns exactly the patch `makefun-diff 1.0.0` returns
— same lines, same Myers edit script with make.fun's deletion-wins tie-break,
same hunk format — but it gets there faster: lines are interned to small
integers once, the Myers search keeps only furthest-x values in typed arrays
(one snapshot per edit depth, nothing allocated per search step), and the
script is rebuilt from those snapshots by arithmetic alone.

## Files

- `solve.js` — dependency-free ES module. `run(input)` returns the patch as
  one string.
- `main.ts` — the harness entrypoint: reads `/input/cases.json`, answers each
  case with `run()`, writes `/output/answers.json`.

## Run

```sh
node main.ts
```

Outside a container, `MAKEFUN_INPUT_DIR` and `MAKEFUN_OUTPUT_DIR` stand in
for `/input` and `/output`:

```sh
MAKEFUN_INPUT_DIR=./input MAKEFUN_OUTPUT_DIR=./output node main.ts
```

## License

MIT — see [LICENSE](LICENSE).
