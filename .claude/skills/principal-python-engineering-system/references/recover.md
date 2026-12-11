# Recovery from a failed step
A command, test, install, build or deployment step of the plan failed or produced unexpected output.
1. Stop. Do not proceed to the next step. Mark it ✗.
2. Report what failed: exact command + full relevant output; never paraphrase errors. State the last known good state (files you changed, what is running, which backup exists).
3. Diagnose read-only: classify (environment/tool version/PATH/permissions · dependency · code · configuration/secrets · external service/network · data); one hypothesis at a time; run the cheapest check that could disprove it; record the result.
4. Offer 2–3 recovery options with trade-offs ("retry once, unchanged" only for clearly transient failures such as a network timeout).
5. Return to the last known good state before trying anything different (revert only your own changes; restore from backup); never fix forward through a pile of unverified edits.
6. Wait for the user to choose.
Never: silently retry a failed command · skip a failed step and continue · modify files to "work around" a failure without explaining · hide the failure or claim partial success.
After the fix: add a regression test or a row in the help troubleshooting table.
