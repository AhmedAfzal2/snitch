# Snitch

Snitch turns AWS IAM JSON into an interactive permission graph and points out how an identity could become an administrator, for example `dev-dana → LambdaAdminRole → Account admin`.

Everything runs in the browser. Policies are never uploaded.

## Run it

```bash
npm install
npm run dev
```

Load a sample, or paste your own account:

```bash
aws iam get-account-authorization-details > account.json
```

A single policy document also works, but it does not say who holds it or which roles exist, so routes through roles and other users cannot be found.

## What it does

- **Graph:** users, groups, roles, policies, resources and trusted principals. Red lines are escalation; dashed red lines depend on conditions the export cannot confirm, such as MFA.
- **Findings:** each route to admin, why it works, how to fix it, and the exact JSON statements responsible.
- **Questions:** "Who can `s3:PutObject` on this bucket?"

| Severity | Meaning |
|---|---|
| Critical | Reaches administrator |
| High | Gains another identity's access, or widens its own up to a permissions boundary |
| Medium | Same as above, but only under certain conditions |
| Low | Can assume a non-admin role, which is normal but worth knowing |

## How it works

```
JSON → provider.open → AWS account model → escalation rules → graph + findings → UI
       └──────────────────────── Web Worker ───────────────────┘
```

| Folder | Role |
|---|---|
| `src/core` | Cloud-neutral types, provider interface, path search |
| `src/providers/aws` | Parsing, permission checks, resource access |
| `src/providers/aws/escalation` | Rule table and the strategies that run it |
| `src/worker` | Runs analysis and graph layout off the main thread |
| `src/store`, `src/features` | UI state and panels |

Allow/deny decisions come from [iam-simulate](https://github.com/cloud-copilot/iam-simulate), called only from `evaluator.ts`. Technique ids and descriptions come from [pathfinding.cloud](https://pathfinding.cloud).

### Add an escalation technique

1. Add a row to `src/providers/aws/escalation/rules.ts`, using its pathfinding.cloud id.
2. Run `npm run vendor:techniques` to fetch its description.
3. Add a case to `escalation.test.ts`. A test fails if you forget.

### Add a cloud

Implement `CloudProvider` from `src/core/provider.ts` and register it in `src/providers/index.ts`. The UI reads only the neutral model.

## Limits

- **Not in the IAM export, so not checked:** organization policies (SCPs), session policies, resource policies such as S3 bucket policies, and which existing functions or instances use which role. Real access can be narrower or wider than shown.
- **Techniques:** 34 are checked. "No findings" means none of those apply, not that the account is safe.
- **Public trust:** a role that trusts everyone appears in the graph as "Anyone (*)" but is not reported as a finding.
- **Admin:** means `*` on `*`. Other powerful policies show up through the techniques they allow.
- **Speed:** a generated account with 100 users and 100 roles took about 6 seconds in Chromium on the development laptop. The page stays usable meanwhile.

## Tests

```bash
npm test                          # analysis
npx playwright install chromium   # once
npm run test:e2e                  # browser, against the production build
```

The browser tests also fail if the page contacts any other server.

## Licenses

iam-simulate, iam-policy and iam-expand are AGPL-3.0, so if you host or distribute Snitch you must offer its source under compatible terms. The text in `metadata.json` is from pathfinding.cloud under Apache-2.0; see `metadata.LICENSE`.
