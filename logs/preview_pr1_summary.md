### Preview pr-1

Preview **lbdw-pr-1**: https://lbdw-pr-1-1602460480284688.aws.databricksapps.com

Lakebase branch `pr-1` forked from `production` at 2026-12-07T09:09:39Z, expires 2026-12-07T13:09:43Z.

**Schema diff** `production` (V002) → `pr-1` (V002)

_(no schema changes)_

Smoke test: FAILED: / answered 503

| step | seconds | result |
| :-- | --: | :-- |
| lint migrations | 0.0 | ok |
| fork pr-1 from production (copy-on-write, ttl 4h) | 7.3 | ok |
| apply migrations on pr-1 | 8.9 | ok |
| schema diff vs parent | 12.8 | ok |
| bundle deploy -t preview | 15.9 | ok |
| grant the preview app's service principal on its branch | 6.2 | ok |
| stamp provenance on the branch | 5.8 | ok |
| start preview app | 165.3 | ok |
| smoke test preview | 9.2 | ok |
