### Bootstrap

Production app: https://lbdw-action-tracker-1602460480284688.aws.databricksapps.com

| step | seconds | result |
| :-- | --: | :-- |
| bundle deploy -t prod (project + production app) | 11.2 | ok |
| migrate production | 9.0 | ok |
| seed production (only if empty) | 5.5 | ok |
| grant the production app's service principal | 6.9 | ok |
| stamp production provenance | 5.8 | ok |
| start production app | 161.0 | ok |
| smoke test production | 9.4 | ok |
