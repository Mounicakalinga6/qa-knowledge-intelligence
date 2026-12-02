# Observed issues

Each entry is based only on evidence in the source project: test code, comments, or commit messages.
Nothing here was reproduced again for these notes.

## BUG-001: Employee list pages overlapped when employees had identical names

- Kind: test bug caused by an API ordering weakness. The test was fixed; the API behaviour is unchanged.
- What happened: without an explicit sort the API orders employees by name. The shared demo has many employees named "PT_User 001", ties have no fixed order, so the same rows appeared on both page 1 and page 2 between calls.
- When: 2026-11-04, Jenkins build #14.
- Fix: the pagination test now sorts by the unique empNumber.
- Source: mcp-project/tests/api-employees-advanced.spec.js:24-28

## BUG-002: Login error alert locator stopped matching, so the invalid-password test timed out

- Kind: test bug (wrong locator). The application showed the error correctly.
- What happened: "rejects login for Admin / wrongpass" timed out waiting for the selector '.oxd-alert-content-message' in Jenkins build #13, while the page showed "Invalid credentials" inside a role="alert" element.
- Cause: the locator was broken on purpose for a self-healing demo (source commit 154808c).
- Fix: the Healer agent changed the locator to '[role="alert"] p' (source commit abefb6f).
- Source: mcp-project/locators/LoginLocators.js:7

## OBS-001: Unknown ids return different error statuses on two endpoints

- Kind: observed API behaviour difference, NOT a confirmed defect. No contract in the source project says which status is correct.
- Employees endpoint: an unknown employee id returns 422 "Invalid Parameter" naming empNumber.
- Admin users endpoint: an unknown user id returns 404 "Record Not Found".
- Sources: mcp-project/tests/api-employees-advanced.spec.js:92-97, mcp-project/tests/api-admin-users.spec.js:35-39, mcp-project/utils/apiSchemas.js:59-74
