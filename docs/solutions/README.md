# Solutions

Write-ups of solved (or fully diagnosed) problems, so the same bug is never debugged twice. Written by the ce-compound step at the end of each phase. Search here before debugging.

One file per problem, grouped by type:

```
docs/solutions/<category>/<short-slug>.md
```

Categories in use: runtime-errors, logic-errors, ui-bugs, performance-issues, test-failures, workflow-issues.

Each file has YAML frontmatter (title, date, category, module, problem_type, component, severity, tags, plus symptoms/root_cause/resolution_type for bugs) and covers the problem, symptoms, what didn't work, the fix, why it works, and prevention (a test, log line or autotest). Docs marked "Status: diagnosed" have a planned fix that is not merged yet.
