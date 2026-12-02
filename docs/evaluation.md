## Evaluation (holdout split, 300 synthetic prompts, 577 sensitive values)

| Method | Recall | Precision | F1 | False alarms | Sensitive characters leaked |
|---|---:|---:|---:|---:|---:|
| Simple regex baseline (email, US phone, SSN, card) | 8.1% | 100.0% | 15.1% | 0 | 87.9% |
| **PromptScrub** | **98.4%** | **100.0%** | **99.2%** | **0** | **0.1%** |

| Type | PromptScrub | Baseline |
|---|---:|---:|
| ADDRESS | 69/69 (100.0%) | 0/69 (0.0%) |
| API_KEY | 92/92 (100.0%) | 0/92 (0.0%) |
| CRYPTO_WALLET | 23/23 (100.0%) | 0/23 (0.0%) |
| DATE_OF_BIRTH | 23/23 (100.0%) | 0/23 (0.0%) |
| EMAIL | 47/47 (100.0%) | 47/47 (100.0%) |
| GOVERNMENT_ID | 23/23 (100.0%) | 0/23 (0.0%) |
| IP_ADDRESS | 46/46 (100.0%) | 0/46 (0.0%) |
| NAME | 139/139 (100.0%) | 0/139 (0.0%) |
| PASSWORD | 14/23 (60.9%) | 0/23 (0.0%) |
| PHONE | 69/69 (100.0%) | 0/69 (0.0%) |
| SECRET_URL | 23/23 (100.0%) | 0/23 (0.0%) |
