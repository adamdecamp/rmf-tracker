# A.U.D.I.T. rule files

These files are copied unchanged from A.U.D.I.T. (Automated User Data Integration and Tracking), so RAMP judges each user's evidence exactly as A.U.D.I.T. does: which evidence a user needs, each system's own evidence requirements (custom types, renewal periods, the Due Soon window, role names), time zones, and evidence dates read from filenames.

- Source: the A.U.D.I.T. repository, commit `d5856d9b4bf16df47c381fe0cfb8529fd587bbac` (main), files `app/filename-utils.ts`, `app/privileged-type-utils.ts`, `app/compliance-time-zone.ts`, `app/compliance-rules.ts`, `app/user-requirements.ts` and `app/domain/requirement-policy.ts`.
- Do not edit them here. Copy newer versions from A.U.D.I.T. instead; `tests/audit.test.ts` fails while they differ from the main branch of a sibling `audit` checkout (its `origin/main` as last fetched, so a feature branch checked out there doesn't count), when one is present.
- RAMP's own reader and evaluation, built on these, is `src/lib/audit-core.ts`.
