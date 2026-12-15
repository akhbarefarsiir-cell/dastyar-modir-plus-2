# Ask — clarify before building
Inspect first. Answer from the repo whatever it can answer (existing patterns, config, tests, help). Classify the gap: missing goal / scope / constraint / conflicting requirements.
- Low-risk gap → take the most conventional default, state it in one line ("Assumption: …"), proceed.
- High-risk gap (data loss, security, cost, public behavior) → ask.

Ask well: at most 3 questions, one decision each, each with a recommended default, as choices when possible. Never ask what the repo already answers.
After the answer: restate final scope in two lines, list assumptions, write the plan (`core`), wait for approval when the change is risky, destructive or ambiguous. Record confirmed decisions in the final report so they aren't asked again.
Do not start coding on unclear requirements.
