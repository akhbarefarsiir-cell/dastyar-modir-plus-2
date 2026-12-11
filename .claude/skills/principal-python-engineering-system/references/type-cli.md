# Project type: CLI
Inspect: entry point (__main__, console script), argument parsing, config/env, exit codes, tests.
Must have: accurate complete `--help` · clear subcommands · meaningful exit codes (0 success, non-zero failure) · errors to stderr, results to stdout · `--dry-run` for destructive actions · confirmation prompts with a `--yes` override · no secrets on the command line (env/files) · idempotent re-runs.
Verify: run `--help`, a success case, an invalid-argument case and a failure case; show the exit codes. The command tree is the interface: document it in the UI-structure page.
