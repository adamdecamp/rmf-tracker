# A.U.D.I.T. rule files

These files are copied unchanged from A.U.D.I.T. (Automated User Data Integration and Tracking), so RAMP judges each user's evidence exactly as A.U.D.I.T. does: which evidence a user needs, each system's own evidence requirements (custom types, renewal periods, the Due Soon window, role names), time zones, and evidence dates read from filenames.

- Source: the A.U.D.I.T. repository, commit `5d55155072001020baaebdbc51eaeb353fe027d6`, files `app/filename-utils.ts`, `app/privileged-type-utils.ts`, `app/compliance-time-zone.ts`, `app/compliance-rules.ts`, `app/user-requirements.ts` and `app/domain/requirement-policy.ts`.
- Do not edit them here. Copy newer versions from A.U.D.I.T. instead; `tests/audit.test.ts` fails while they differ from a sibling `audit` checkout, when one is present.
- RAMP's own reader and evaluation, built on these, is `src/lib/audit-core.ts`.
