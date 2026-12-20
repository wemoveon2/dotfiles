# Size the experiment and analyze the decision

## Plan the amount of information

1. Pick the primary contrast, unit of analysis, and error or precision target first. Justify the smallest useful gain or acceptable loss from the costs, benefits, and risks of the decision, not from the observed results. A minimum detectable effect (MDE) is a property of the design, variance, power and test; it need not equal the smallest useful change.
2. Estimate plausible variability from comparable historical runs, a feasibility pilot, or explicit scenarios. Use variation of **paired differences** for a paired comparison, and between- and within-cluster variation, cluster sizes, and within-unit correlations for nested or repeated designs. Account for planned imbalance, incomplete follow-up, and multiplicity or sequential rules if they affect power. Plan enrollment and elapsed time, not just metric rows.
3. Use a calculation matched to the actual test and design. For two equally sized independent arms, a continuous outcome with common unit-level standard deviation `σ`, a two-sided test of zero difference at `α`, and target power `1−β` against difference `Δ`, a normal approximation is `n per arm ≈ 2σ²(z_(1−α/2)+z_(1−β))²/Δ²`. With `σ=10`, `Δ=5`, `α=.05`, and 80% power this rounds up to 63 independent units per arm before losses; check with the planned t-test and adjust. This is not a formula for proportions, clustered data, tail percentiles, or proving a margin. To prove a minimum gain, power against a plausible effect *beyond* that gain; equivalence and noninferiority also require their own margins and power calculations.
4. For complex designs, simulate assignment and correlated data at plausible true effects and variance components, then apply the exact planned estimator, missingness handling, and decision rule. Report rejection/decision rates or achieved interval widths and sensitivity to plausible inputs. Check type I error at relevant null boundaries. For small numbers of independent clusters, use a method with defensible small-sample performance; naive row-level inference or undifferentiated cluster-robust asymptotics can be misleading. If the budget cannot support the decision, narrow the aim, reduce measurement noise, add truly independent units, or label the study a pilot.

## Start with the design and outcome scale

- Reconcile eligibility, assignment and exposure, unit counts, planned cells, actual run order, and losses. Preserve the planned analysis population and account for missing outcomes; compare dropout or failed runs by treatment and investigate whether treatment itself causes failures. A complete-case or per-protocol analysis can change the target or introduce bias.
- For two independent continuous groups, estimate the difference and use unequal-variance (Welch) inference when equal variance is not justified. For multiple levels use a categorical linear model or one-way ANOVA and contrasts; use heteroscedastic inference if appropriate. For paired or blocked data, analyze within-pair or within-block contrasts or an equivalent model. For clusters or repeated measures, fit or test with the relevant dependence and strata. For randomization inference, reproduce the assignment scheme (permuting rows across blocks or clusters generally does not do this); the reference test must match the null. For resampling, preserve dependence and the design; resample independent clusters or pairs when the inferential target and method warrant it, not individual rows by default.
- For binary, count, or time-to-event outcomes choose methods suited to probabilities, counts/exposure, or censoring. For a ratio, quantile, or tail latency, define the aggregation target first (ratio of totals is not mean of unit ratios); account for dependence when computing uncertainty. Don't report only success latency if one arm times out more often without a separate failure analysis and a clear definition of what the latency estimate represents.
- Inspect raw outcomes, fitted vs residuals, residual spread by arm or block, run-order/time trends and unusual observations. In a normal-error model use a Q–Q plot as a diagnostic, not a proof. Unequal spread, serial correlation, or influential points require different remedies. Verify data errors rather than deleting “outliers” by result. A transformation can change the estimand; make that explicit before interpreting or back-transforming. Report material sensitivity to defensible alternative assumptions, especially with few independent units.

## Contrasts, multiple claims and stopping

- Predefine contrasts and the confirmatory family. For a finite set of planned contrasts use a suitable family-wise adjustment such as Bonferroni simultaneous intervals; for all pairwise mean differences or comparisons to a common control consider Tukey or Dunnett respectively when the fitted model and assumptions support them. State whether reported intervals are individual or simultaneous. Planning contrasts alone does not remove multiplicity; use discovery-focused methods only when discovery is the aim and label follow-up accordingly.
- Run to the specified sample size and measurement horizon, or use a valid sequential method with its stopping rule and matching inference. Monitoring for harm/data integrity is useful; it does not make ordinary fixed-horizon p-values or intervals valid for declaring early efficacy. If stopping, exclusions, or endpoints changed after seeing results, disclose that and qualify the inference. A separate DOE follow-up stage used to confirm a candidate is not the same as repeatedly testing accumulating data for a win.

## Turn bounds into decisions

Let `d = treatment − control`, coded so larger is better (reverse the sign for a smaller-is-better outcome if helpful). Use confidence bounds that match the prespecified error rate, sidedness, and multiplicity or sequential plan.

| Claim | Evidence needed |
| --- | --- |
| Improvement over control | Appropriate lower bound above zero (or a matched test of the stated claim) |
| At least a worthwhile gain `G` | Lower bound above `G`; a positive estimate or p-value alone is insufficient |
| Noninferiority, largest acceptable loss `M > 0` | One-sided lower bound above `−M`; not evidence of improvement unless the improvement criterion also holds |
| Practical equivalence in `(L, U)` | Both equivalence nulls rejected; for standard TOST at α=.05 for a single contrast, the corresponding 90% two-sided interval must lie entirely inside `(L, U)` |
| Inconclusive or fail | If uncertainty spans the decision boundary, do not claim passage or equivalence; distinguish inconclusive from evidence of unacceptable loss, and apply separately defined guardrail vetoes |

Report the estimate and interval, units and direction, comparator and outcome horizon, sample sizes at assignment and measurement levels, model, diagnostics, guardrails, deviations, and generalization limits. For example: “Yield rose by 2 percentage points (95% CI −1 to +5); the interval includes the +3 point adoption hurdle and a loss, so this does not establish a worthwhile gain.” If giving a p-value, state the null and model; it is not the probability the null is true or a measure of importance. Confirm a selected setting with new data rather than treating the best observed cell as an unbiased estimate.

## Sources

- Penn State STAT 503, [one-factor design and sample size](https://online.stat.psu.edu/stat503/Lesson03), [split-plot error structure](https://online.stat.psu.edu/stat503/Lesson14).
- NIST/SEMATECH, [Bonferroni intervals for contrasts](https://www.itl.nist.gov/div898/handbook/prc/section4/prc473.htm) and [DOE analysis](https://www.itl.nist.gov/div898/handbook/pri/section4/pri4.htm).
- ASA, [statement on p-values and statistical significance](https://doi.org/10.1080/00031305.2016.1154108); Lakens, [equivalence testing primer](https://pmc.ncbi.nlm.nih.gov/articles/PMC5502906/).
