### Preview pr-2

Preview **lbdw-pr-2**: https://lbdw-pr-2-1602460480284688.aws.databricksapps.com

Lakebase branch `pr-2` forked from `production` at 2026-12-07T09:32:16Z, expires 2026-12-07T13:34:25Z.

**Schema diff** `production` (V002) → `pr-2` (V005)

| change | object |
| :-- | :-- |
| added table/view | `v_owner_risk` |
| added column | `action_item.due_date` |
| added column | `action_item.priority` |
| added index | `idx_action_item_open_due` |

Smoke test: passed

| step | seconds | result |
| :-- | --: | :-- |
| lint migrations | 0.0 | ok |
| fork pr-2 from production (copy-on-write, ttl 4h) | 7.2 | ok |
| apply migrations on pr-2 | 14.5 | ok |
| schema diff vs parent | 14.1 | ok |
| bundle deploy -t preview | 18.3 | ok |
| grant the preview app's service principal on its branch | 2.1 | ok |
| stamp provenance on the branch | 1.9 | ok |
| start preview app | 134.1 | ok |
| smoke test preview | 9.5 | ok |
