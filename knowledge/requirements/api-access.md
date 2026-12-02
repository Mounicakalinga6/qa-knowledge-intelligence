# API access and contract requirements

Derived only from behaviour the existing API tests assert against the OrangeHRM demo, and from
their comments. This is not an official product specification. Every bullet names its source lines.

- **REQ-API-AUTH-01**: Requests to the employees API and the admin users API without a valid logged-in session are rejected with HTTP 401.
  Sources: mcp-project/tests/api-employees.spec.js:25-50, mcp-project/tests/api-admin-users.spec.js:52-60
- **REQ-API-AUTH-02**: A request that sends a fake or invalid session cookie is rejected with HTTP 401.
  Source: mcp-project/tests/api-employees-advanced.spec.js:117-126
- **REQ-API-EMP-01**: Paging through the employee list with limit and offset never returns the same employee on two different pages.
  Source: mcp-project/tests/api-employees-advanced.spec.js:23-39
- **REQ-API-EMP-02**: An invalid query parameter on the employee list, such as a negative limit or an unknown sort field, returns HTTP 422 naming that parameter.
  Source: mcp-project/tests/api-employees-advanced.spec.js:99-113
- **REQ-API-USERS-01**: Admin user API responses, both the list and a single user, never contain a password field.
  Source: mcp-project/tests/api-admin-users.spec.js:41-50
