# Experiment protocol and readout

Use the sections needed for the decision. Replace placeholders, or mark them unresolved; do not turn a placeholder into an assumed fact. Freeze the version before the confirmatory run and log changes with date, reason, and whether anyone had seen outcomes.

## Protocol

| Field | What to record |
| --- | --- |
| Decision and scope | Owner, action, target population/workloads, versions/environments, time window, scope exclusions |
| Baseline and intervention | Control, factors, levels and units, forbidden combinations, expected interactions, deployment or operating conditions |
| Estimand | Population, contrast and sign, outcome calculation (including denominator, aggregation/weights, and window), treatment policy for non-exposure or non-compliance |
| Success and safety | Primary metric, useful gain/acceptable loss, required confidence or error rate, guardrail thresholds and actions; confirmatory vs exploratory outcomes |
| Design and replication | Assignment unit for each factor; measurement and sampling units; blocks and their rationale; treatments per block; independent units per cell and at each stratum; carryover or interference controls |
| Allocation | Randomization and scheduling rules, ratio or run order, seed or saved allocation record, who generates/sees assignment, blinding if feasible |
| Size and time | Variance/rate/correlation sources, contrast and target effect, power or target precision, sensitivity range, resource budget, losses, enrollment cutoff and follow-up; reserve for confirmation |
| Measurement and exceptions | Instrument/telemetry checks, setup/reset/warm-up, environment and version recording, eligibility, protocol deviations, outages, retries, timeouts, missingness and permitted replacement runs |
| Analysis and stopping | Contrast/model and error strata, checks for missingness/imbalance and assumptions, multiple claims, planned sensitivity analyses, fixed end or sequential rule, harm/integrity stop, and action for inconclusive results |

## Run sheet or assignment log

Keep the planned allocation immutable and log what happened separately (use opaque IDs where appropriate). For a physical experiment or benchmark the following columns are a starting point; include parent unit IDs for hierarchical designs, and link child measurements rather than counting them as additional runs.

```text
run_id,planned_order,block_id,assignment_unit_id,planned_treatment,actual_treatment,
actual_start,actual_end,versions_and_conditions,status,deviation_reason,raw_measurement_ref
```

Before launch, check allowed combinations, balance, cell counts, order restrictions, working telemetry, and ability to reconstruct the intended analysis. During the run, keep failures and retries linked to the original assignment. For online experiments keep the unit-level assignment, eligibility/trigger and outcome logs necessary to reconcile denominators.

## Readout

1. **Decision and why:** state the result against the prespecified success/guardrail boundaries and what to do next.
2. **Planned vs executed:** describe context, actual allocation, counts by arm and unit level, time window, integrity checks, failures, missing outcomes, exclusions, and changes to the protocol.
3. **Effect and uncertainty:** include raw summaries, primary estimate in operating units with its interval, model/contrast, and diagnostics. Separate secondary and exploratory results. Distinguish a conditional result on these settings or workloads from a broader claim.
4. **Next evidence:** for an inconclusive result say which boundary remains unresolved; for a screened winner or optimized setting give the fresh confirmation design and what it must show.
