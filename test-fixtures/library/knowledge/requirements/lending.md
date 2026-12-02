# FIXTURE lending requirements

Synthetic requirements for a fictional library app. Used only by the fixture tests.

- **FIXTURE-REQ-LEND-01**: Borrowing a book reduces the number of available copies of that book by one.
  Source: tests/loans.spec.js:6-10
- **FIXTURE-REQ-LEND-02**: Returning a borrowed book increases the number of available copies by one.
  Source: tests/loans.spec.js:12-16
- **FIXTURE-REQ-LEND-03**: A member cannot have more than five books on loan at the same time; a sixth borrow is refused.
  Source: none (planted gap)
- **FIXTURE-REQ-LEND-04**: An overdue loan shows a late fee on the member's account page.
  Source: tests/loans.spec.js:18-21
- **FIXTURE-REQ-LEND-05**: Renewing a loan extends its due date by fourteen days.
  Source: none (planted gap)
