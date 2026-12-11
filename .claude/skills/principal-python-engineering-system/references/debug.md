# Debug — runtime errors, failing tests, unexpected behavior
Sequence: Reproduce → Observe → Collect evidence → Find the failure boundary → Form ONE hypothesis → Test it → Fix the root cause → Add a regression test → Verify.
Capture the exact command + full relevant output; never paraphrase errors. Always separate: symptom · root cause · fix · regression protection.
Minimal safe fix. If the root cause is out of scope or large: apply the smallest mitigation, label it "workaround", report the real fix as a remaining issue (`decide`).
A failing step of the plan itself (install, build, deploy) → `recover`, not trial-and-error here. A test that fails inside this loop because that failure is the object of the work is NOT a failed step.
