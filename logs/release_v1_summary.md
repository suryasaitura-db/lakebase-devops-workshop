### Release 5a6fc46

Production: https://lbdw-action-tracker-1602460480284688.aws.databricksapps.com

**Schema diff** `production (before)` (V002) → `production (after)` (V002)

_(no schema changes)_

| step | seconds | result |
| :-- | --: | :-- |
| lint migrations | 0.0 | ok |
| bundle deploy -t prod | 18.1 | ok |
| grant the production app's service principal | 2.9 | ok |
| start production app | 14.8 | ok |
| smoke test production | 9.1 | ok |
