# Synthetic test fixtures (fictional library app)

Used only by tests/fixtures.spec.js, which indexes this folder into a temporary directory.
Never part of the real index (tests/purity.spec.js checks that). Every id starts with FIXTURE-.

Planted answers:
- Duplicate pair: "FIXTURE borrowing a book decreases the available copy count" (tests/loans.spec.js)
  and "FIXTURE checking out a book lowers the number of available copies" (tests/checkout.spec.js).
- Covered requirements: FIXTURE-REQ-LEND-01, -02, -04.
- Uncovered requirements: FIXTURE-REQ-LEND-03, -05 (no test checks them).
- Bug note: FIXTURE-BUG-1 (late fee doubled on holidays).
