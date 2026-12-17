# Knowledge graph benchmark: NTSB HWY18MH010, Tempe AZ, March 18 2018

Run `r2` · answer model claude-sonnet-5 · judge claude-opus-5-5 (blind to mode) · questions sha256 e9d956e2d43e

## Overall
| Mode | Score | Usefulness (1-5) | Errors | Pitfalls hit | Citations valid | Median time | p95 time | Cost / answer |
|---|---|---|---|---|---|---|---|---|
| off | 30% | 2.3 | 20 | 6 | 100% | 36.0s | 160.2s | $0.395 |
| brief | 30% | 2.5 | 16 | 1 | 100% | 43.6s | 151.4s | $0.409 |
| research | 46% | 3.0 | 24 | 7 | 100% | 84.5s | 321.3s | $0.635 |

## lookup
| Mode | Score | Usefulness (1-5) | Errors | Pitfalls hit | Citations valid | Median time | p95 time | Cost / answer |
|---|---|---|---|---|---|---|---|---|
| off | 41% | 2.7 | 3 | 0 | 100% | 26.2s | 49.8s | $0.322 |
| brief | 39% | 2.3 | 7 | 1 | 100% | 39.2s | 46.8s | $0.347 |
| research | 38% | 2.7 | 7 | 1 | 100% | 72.4s | 123.6s | $1.051 |

## cross_document
| Mode | Score | Usefulness (1-5) | Errors | Pitfalls hit | Citations valid | Median time | p95 time | Cost / answer |
|---|---|---|---|---|---|---|---|---|
| off | 34% | 2.4 | 6 | 1 | 100% | 30.7s | 50.3s | $0.401 |
| brief | 36% | 2.6 | 4 | 0 | 100% | 42.6s | 81.6s | $0.263 |
| research | 54% | 3.2 | 10 | 4 | 100% | 66.7s | 116.0s | $0.451 |

## timeline
| Mode | Score | Usefulness (1-5) | Errors | Pitfalls hit | Citations valid | Median time | p95 time | Cost / answer |
|---|---|---|---|---|---|---|---|---|
| off | 36% | 2.0 | 8 | 5 | 100% | 90.9s | 90.9s | $0.415 |
| brief | 10% | 1.5 | 0 | 0 | 100% | 67.8s | 67.8s | $0.458 |
| research | 50% | 3.0 | 3 | 1 | 100% | 321.3s | 321.3s | $0.306 |

## strategy
| Mode | Score | Usefulness (1-5) | Errors | Pitfalls hit | Citations valid | Median time | p95 time | Cost / answer |
|---|---|---|---|---|---|---|---|---|
| off | 16% | 2.0 | 3 | 0 | 100% | 39.4s | 160.2s | $0.431 |
| brief | 25% | 3.0 | 5 | 0 | 100% | 50.5s | 151.4s | $0.612 |
| research | 40% | 3.0 | 4 | 1 | 100% | 115.7s | 195.3s | $0.637 |

## Per question (score)
| Question | off | brief | research |
|---|---|---|---|
| q01 | 36% | 21% | 43% |
| q02 | 38% | 38% | 0% |
| q03 | 50% | 57% | 71% |
| q04 | 33% | 56% | 72% |
| q05 | 28% | 28% | 44% |
| q06 | 11% | 44% | 61% |
| q07 | 56% | 44% | 44% |
| q08 | 40% | 10% | 50% |
| q09 | 73% | 0% | n/a |
| q10 | 0% | 20% | 50% |
| q11 | 0% | 20% | 50% |
| q12 | 18% | 36% | 55% |
| q13 | 44% | 44% | 56% |
| q14 | 0% | 0% | 0% |

## Graph builds
- 2026-10-01T00:26 cold: ready, 641s, $13.63, 271 entities, 418 relations

Costs are API-equivalent USD as reported by the model gateway. Scores weight essential facts double; partial credit is half.