# Admin user search requirements

Derived only from the planner agent's test plan for Admin > User Management > System Users.
This is not an official product specification. Every bullet names the plan lines it comes from.

- **REQ-ADMIN-SEARCH-01**: Searching System Users by the username "Admin" shows a result row whose Username and User Role are both "Admin".
  Source: mcp-project/specs/admin-user-search.plan.md:13-24
- **REQ-ADMIN-SEARCH-02**: Each search result row shows the user's Employee Name and Status; for the built-in Admin user that is the employee name and "Enabled".
  Source: mcp-project/specs/admin-user-search.plan.md:24
- **REQ-ADMIN-SEARCH-03**: Before any filter is applied, the System Users page loads the full list of users, mixing Admin and ESS roles.
  Source: mcp-project/specs/admin-user-search.plan.md:31-32
- **REQ-ADMIN-SEARCH-04**: Filtering by User Role "Admin" and searching shows at least one row, and no row has the ESS role.
  Source: mcp-project/specs/admin-user-search.plan.md:33-37
- **REQ-ADMIN-SEARCH-05**: Searching for a username that does not exist shows "No Records Found" in the record count area and an empty results table.
  Source: mcp-project/specs/admin-user-search.plan.md:46-49
- **REQ-ADMIN-SEARCH-06**: Searching for a username that does not exist also shows a brief info toast message saying "No Records Found".
  Source: mcp-project/specs/admin-user-search.plan.md:48
