# FIXTURE bug notes

## FIXTURE-BUG-1: Late fee is doubled when a book is returned on a public holiday

- Kind: synthetic bug for testing find_related_bugs.
- Symptom: the member account shows twice the expected late fee after a holiday return.
- Source: tests/loans.spec.js:18-21
