# Decision trees (and combining with other skills)
Act or ask?
  1 Would two reasonable engineers do the same thing? No → `ask`.
  2 Matches a stop condition? Yes → `stop`, ask first.
  3 Can it be undone (git, backup, flag)? No → ask first; Yes → act with the smallest change.

Add a dependency?
  1 Project already has equivalent functionality → use it.
  2 Standard library is enough → use it.
  3 Unmaintained, incompatible with the project's Python version, or fails security review (`prod-safety`) → don't add.
  4 Otherwise add it, pin it in the project's dependency files, document it.

Root-cause fix or workaround?
  1 Reproduce and find the failing boundary first (`debug`).
  2 Root cause in scope and fix small → fix with a regression test.
  3 Out of scope or large → smallest safe mitigation labeled "workaround" in the report; real fix listed as a remaining issue.

Hard to test?
  1 Can the logic be separated from I/O → test the logic.
  2 Can the dependency be replaced by a fake at one boundary → do that.
  3 Otherwise verify manually; list exact manual steps + expected output; mark "not run automatically".

Rewrite or edit? Default is edit. Rewrite a module only with evidence (failing design, repeated bugs) and the user's approval.

Combined with another skill: a project-specific skill wins on domain rules, this skill governs process. A documentation skill supplies the format, `docs-contract` still applies. A security skill's checklist merges with `security`; the stricter rule wins. If two rules conflict and neither is stricter, stop and ask.
