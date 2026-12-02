# Retrieval quality report

Generated 2026-12-02T06:18:08.079Z by tests/quality.spec.js. Index: 87 chunks, 209 vectors,
source commit 2eca232, model Xenova/all-MiniLM-L6-v2 @ 751bff3.

Every golden question is run through its real tool, with thresholds and k applied, so these are the results a client sees.
Thresholds were calibrated on the calibration half (odd ids) only. The targets are measured on the evaluation half (even ids).

## Targets (evaluation half)

| Target | Required | Result | Status |
|---|---|---|---|
| Evidence integrity (all evidence, both halves) | 100% | 100.0% of 98 items | met |
| hit@3, ranked questions | >= 0.8 | 0.875 (n=8) | met |
| No-answer correctness | >= 80.0% | 100.0% (n=5) | met |

## All metrics

| Metric | Calibration half | Evaluation half |
|---|---|---|
| Ranked questions (search, analyze, bugs, proposed duplicates) | 7 | 8 |
| hit@1 | 0.714 | 0.875 |
| hit@3 | 0.714 | 0.875 |
| hit@5 | 0.714 | 0.875 |
| MRR | 0.714 | 0.875 |
| No-answer correctness | 100.0% (n=5) | 100.0% (n=5) |
| Coverage status correct | 100.0% (n=2) | 50.0% (n=2) |
| Duplicate scan finds the expected pair | 100.0% (n=1) | n/a (n=0) |

hit@k counts the first correct result within the top k of the tool output (at most 5, all above the relevance threshold).
A result is correct when it comes from an expected file and its line range overlaps an expected range.

## Per question

| Id | Half | Tool | Result | Detail |
|---|---|---|---|---|
| Q01 | calibration | search_knowledge | correct | first correct answer at rank 1 |
| Q02 | evaluation | search_knowledge | correct | first correct answer at rank 1 |
| Q03 | calibration | search_knowledge | correct | first correct answer at rank 1 |
| Q04 | evaluation | search_knowledge | correct | first correct answer at rank 1 |
| Q05 | calibration | search_knowledge | **miss** | no correct answer in the top 5 |
| Q06 | evaluation | search_knowledge | **miss** | no correct answer in the top 5 |
| Q07 | calibration | search_knowledge | correct | first correct answer at rank 1 |
| Q08 | evaluation | search_knowledge | correct | first correct answer at rank 1 |
| Q09 | calibration | analyze_requirement | **miss** | no correct answer in the top 5 |
| Q10 | evaluation | analyze_requirement | correct | first correct answer at rank 1 |
| Q11 | calibration | analyze_requirement | correct | first correct answer at rank 1 |
| Q12 | evaluation | analyze_requirement | correct | first correct answer at rank 1 |
| Q13 | calibration | find_coverage_gaps | correct | expected covered, got covered |
| Q14 | evaluation | find_coverage_gaps | **miss** | expected uncovered, got weak (The best matching test matches REQ-ADMIN-SEARCH-05 more closely (0.78).) |
| Q15 | calibration | find_coverage_gaps | correct | expected weak, got weak (The best matching test matches REQ-ADMIN-SEARCH-01 more closely (0.711).) |
| Q16 | evaluation | find_coverage_gaps | correct | expected covered, got covered |
| Q17 | calibration | find_duplicate_tests | correct | expected pair returned at rank 14 of 14 |
| Q18 | evaluation | find_duplicate_tests | correct | first correct answer at rank 1 |
| Q19 | calibration | find_related_bugs | correct | first correct answer at rank 1 |
| Q20 | evaluation | find_related_bugs | correct | first correct answer at rank 1 |
| Q21 | calibration | search_knowledge | correct | no_relevant_evidence |
| Q22 | evaluation | search_knowledge | correct | no_relevant_evidence |
| Q23 | calibration | search_knowledge | correct | no_relevant_evidence |
| Q24 | evaluation | search_knowledge | correct | no_relevant_evidence |
| Q25 | calibration | search_knowledge | correct | no_relevant_evidence |
| Q26 | evaluation | search_knowledge | correct | no_relevant_evidence |
| Q27 | calibration | search_knowledge | correct | no_relevant_evidence |
| Q28 | evaluation | search_knowledge | correct | no_relevant_evidence |
| Q29 | calibration | search_knowledge | correct | no_relevant_evidence |
| Q30 | evaluation | search_knowledge | correct | no_relevant_evidence |

## Thresholds (config/thresholds.json)

- relevance: 0.502 (best calibration interval 0.49-0.515; 10/12 calibration questions handled)
- duplicate: 0.755 (highest threshold (rounded down to 0.005) that still returns every expected duplicate pair in the calibration half)
- coverage: covered 0.502, weak 0.502. covered and weak both equal relevance: weak is decided by requirement competition (see findCoverageGaps).

## Change history (threshold-free ranking, from reports/metrics-history.jsonl)

| Change | Calibration hit@3 | Calibration MRR | Evaluation hit@3 | Evaluation MRR |
|---|---|---|---|---|
| baseline: pure vector, raw identifiers | 0.857 | 0.821 | 0.857 | 0.799 |
| identifiers split into words | 0.857 | 0.893 | 0.857 | 0.814 |
| single view (after identifier split, rerun) | 0.857 | 0.893 | 0.857 | 0.814 |
| multi-view: description + title + comments | 0.857 | 0.878 | 0.857 | 0.893 |
| multi-view, title view only if 4+ words | 0.857 | 0.878 | 0.857 | 0.893 |
| no title view for note ids | 0.857 | 0.878 | 0.857 | 0.893 |
| phase 3 state | 0.857 | 0.878 | 0.857 | 0.893 |
| bug titles keep their sentence view (id stripped) | 0.857 | 0.878 | 0.857 | 0.893 |

These rows rank the whole index without a threshold, so they differ from the tool results above.

## Known misses and limitations

- **Coverage is similarity, not assertion checking.** A requirement with no test, but close in topic to an existing test, is
  reported "weak" instead of "uncovered" (golden Q14, fixture FIXTURE-REQ-LEND-03). The tool returns the matching tests so a
  person can read their assertions; the status alone is not proof.
- **Some answers score just under the relevance threshold** (for example Q05 and Q06): the correct chunk is found but
  scores below 0.5, so the tool returns nothing rather than risk padding no-answer questions with noise.
- **Grouped analysis can miss a test** when requirement notes and plans outscore it (Q09).
- **Small golden set.** 30 questions; one question moves a half-set metric by 12-20 points. Treat the numbers as a check, not a benchmark.
- **Evaluation half seen during development.** One fix (bug note titles losing their sentence view) was a regression revealed by
  an evaluation question (Q20); the fix restores the rule's intended behaviour and is recorded in the change history.

