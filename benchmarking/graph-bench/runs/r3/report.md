# Knowledge graph benchmark: NTSB HWY18MH010, Tempe AZ, March 18 2018

Run `r3` · answer model claude-sonnet-5 · judge claude-opus-5-5 (blind to mode) · questions sha256 e9d956e2d43e

## Overall
| Mode | Score | Usefulness (1-5) | Errors | Pitfalls hit | Citations valid | Median time | p95 time | Cost / answer |
|---|---|---|---|---|---|---|---|---|
| off | 42% | 2.7 | 8 | 2 | 100% | 45.0s | 121.0s | $0.683 |
| brief | 54% | 3.1 | 14 | 2 | 100% | 56.0s | 149.4s | $0.579 |
| research | 44% | 2.8 | 14 | 5 | 100% | 110.3s | 324.8s | $1.051 |

## lookup
| Mode | Score | Usefulness (1-5) | Errors | Pitfalls hit | Citations valid | Median time | p95 time | Cost / answer |
|---|---|---|---|---|---|---|---|---|
| off | 70% | 3.7 | 0 | 0 | 100% | 34.4s | 36.9s | $0.232 |
| brief | 66% | 3.0 | 4 | 0 | 100% | 78.7s | 149.4s | $1.102 |
| research | 70% | 3.3 | 5 | 1 | 100% | 271.9s | 324.8s | $1.259 |

## cross_document
| Mode | Score | Usefulness (1-5) | Errors | Pitfalls hit | Citations valid | Median time | p95 time | Cost / answer |
|---|---|---|---|---|---|---|---|---|
| off | 30% | 2.2 | 3 | 0 | 100% | 74.6s | 121.0s | $0.541 |
| brief | 59% | 3.0 | 5 | 2 | 100% | 45.0s | 89.3s | $0.562 |
| research | 37% | 2.2 | 3 | 1 | 100% | 110.3s | 125.6s | $1.186 |

## timeline
| Mode | Score | Usefulness (1-5) | Errors | Pitfalls hit | Citations valid | Median time | p95 time | Cost / answer |
|---|---|---|---|---|---|---|---|---|
| off | 46% | 3.0 | 3 | 1 | 100% | 95.3s | 95.3s | $2.312 |
| brief | 76% | 3.5 | 2 | 0 | 100% | 114.7s | 114.7s | $0.497 |
| research | 55% | 3.0 | 6 | 3 | 100% | 122.8s | 122.8s | $0.607 |

## strategy
| Mode | Score | Usefulness (1-5) | Errors | Pitfalls hit | Citations valid | Median time | p95 time | Cost / answer |
|---|---|---|---|---|---|---|---|---|
| off | 34% | 2.5 | 2 | 1 | 100% | 66.9s | 89.9s | $0.384 |
| brief | 29% | 3.3 | 3 | 0 | 100% | 46.9s | 83.4s | $0.250 |
| research | 29% | 3.0 | 0 | 0 | 100% | 63.1s | 153.5s | $0.949 |

## Per question (score)
| Question | off | brief | research |
|---|---|---|---|
| q01 | 64% | 64% | 43% |
| q02 | 88% | 69% | 88% |
| q03 | 57% | 64% | 79% |
| q04 | 22% | 67% | 67% |
| q05 | 50% | 61% | 0% |
| q06 | 0% | 50% | 61% |
| q07 | 56% | 67% | 56% |
| q08 | 20% | 50% | 0% |
| q09 | 82% | 82% | 91% |
| q10 | 10% | 70% | 20% |
| q11 | 10% | 20% | 0% |
| q12 | 55% | 36% | 36% |
| q13 | 72% | 61% | 78% |
| q14 | 0% | 0% | 0% |

## Graph builds
- 2026-10-01T00:26 cold: ready, 641s, $13.63, 271 entities, 418 relations
- 2026-10-01T01:55 warm: ready, 182s, $4.88, 282 entities, 420 relations

Costs are API-equivalent USD as reported by the model gateway. Scores weight essential facts double; partial credit is half.