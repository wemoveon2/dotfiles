---
name: design-experiments
description: Design, size, review, and interpret planned experiments (DOE), including one-factor comparisons and ANOVA, randomized blocks, factorial screening, response surfaces, benchmarks, and online A/B tests. Use to choose treatments and controls, define an experimental unit and replication, build a run plan, check power, or make a decision from experimental results.
---

# Design experiments

Start with the decision and the comparison, not a statistical test. Use the smallest design that can distinguish the effects that matter with decision-grade precision. If asked to review a plan or interpret finished runs, reconstruct what was actually assigned and measured before proposing an analysis.

## 1. Define the question

- State the decision, incumbent or control, intervention, eligible population or workloads, and scope (settings, versions, sites, and time window). Define the **estimand**: the effect to estimate, expressed as a comparison, direction, metric, and aggregation rule over named units. For a rate, specify numerator and denominator; for repeated outcomes, specify when follow-up starts and ends.
- Name the primary outcome and contrast, smallest worthwhile change or tolerable loss in natural units, and guardrails that cannot be traded away. Separate confirming a claim from screening, modeling a response, or optimizing settings.
- List factor levels and feasible combinations, nuisance variables, likely interactions, budget, and hard-to-change settings. Ask about missing details only if they could change the design or decision. Do not invent a variance, budget, threshold, or sample size. If necessary, give a conditional comparison or pilot plan and mark what blocks execution.

## 2. Design around assignment

- For each factor, identify the **experimental unit**: the smallest unit that can receive a different assignment under the design. Record measurement units separately. Replicate treatment applications across distinct units at that factor’s assignment level, not across rows or reruns of the same readout. Coupons within a batch do not replicate a batch-assigned treatment, and requests within a user do not replicate a user-assigned treatment. Identify interference and carryover before choosing the unit.
- Randomize among eligible units, or within prespecified blocks. Balance allocation where feasible; pair comparable units or run both treatments on the same unit only when the design and carryover allow it. If a factor can only change at batch or session level, randomize at that level and account for it in the analysis. Never put every baseline on one day and every treatment on another and assume adjustment can separate them.
- Start with a completely randomized comparison for one factor, or a blocked comparison for known nuisance variation. Use factorials if interacting factors matter, fractions for screening only with acceptable aliases, and response surfaces for local quantitative optimization. Read [design selection and examples](references/design-patterns.md) for the exact branch and tradeoffs. If assignment is not randomized, describe the basis and limits of any causal claim; don't label a before/after comparison an A/B test.

## 3. Check estimability and size before running

- Check that the planned run matrix can estimate each primary contrast after accounting for blocks, design restrictions, and plausible losses. Check aliases, independent replication and error degrees of freedom at every assignment level; reserve runs for follow-up or fresh confirmation when selecting settings.
- Plan for target power at a justified alternative, or for useful interval width. Use the relevant unit-level or paired variability, or cluster counts and correlations. Check pessimistic inputs and show the attainable power or precision if budget is fixed. A pilot can estimate variability or test feasibility; don't power a confirmatory test from a noisy pilot effect estimate alone. See [power and analysis](references/analysis-and-decisions.md).

## 4. Freeze and execute the plan

- Write the assignment algorithm, eligible units and blocks, random seed or allocation record, planned run order, and allowed restrictions. Specify warm-up, washout, measurement and environment controls, failure and retry rules, missing outcomes, and when to stop. Use a fixed horizon or a prespecified valid sequential rule; distinguish safety stops from efficacy decisions.
- Dry-run the measurement and logging pipeline. Capture assigned and actual treatment, unit/block IDs, order and timestamps, settings, status, deviations, and raw outcomes. Reconcile planned versus executed runs, including failed runs and dropouts. Never silently rerun or discard an outcome because it looks unfavorable. Use [the protocol template](references/protocol-template.md) for a handoff-ready plan and run sheet.

## 5. Analyze and decide

- Fit or test the planned contrast using the assignment structure and outcome scale. Check distributions and residuals as appropriate, including spread by treatment and patterns in run order. Distinguish design flaws (confounding, missing cells, interference) from model flaws; a new test cannot recover missing treatment replication.
- Report the estimate in operational units with uncertainty, arm summaries and counts of independent units, the analysis window, actual deviations, and the scope of inference. Control multiplicity for the prespecified family of claims. Separate exploratory findings. A significant effect can be too small to matter; a nonsignificant result is not equivalence.
- Say what action the bounds and guardrails support: adopt or advance, reject, confirm independently, or declare inconclusive and identify the most useful next run or measurement. For plan-only requests, return a proposed design, rationale and alternatives, run count or what is missing to size it, model/contrast, and go/no-go rule. Only produce a runnable allocation when the units, constraints, and randomization are specified.
