# Privacy and user data
Inventory every kind of personal data (user ids, usernames, phone numbers, messages, files, IPs) and where it is stored, logged, cached, backed up.
Minimize: collect and keep only what a feature needs.
Protect: role-limited access; secrets and personal data never in git or logs (mask or hash ids where possible); encryption in transit, and at rest when sensitive.
Retention + deletion: how long data lives; how a user's data is exported and deleted; what happens in backups (document in the backup/restore and uninstall pages).
Exports and backups containing personal data go only to intended recipients; help pages say so. Automatic backups go only to the owner's report bot via `report-backup` (secrets masked). List the external services that receive user data.
Verify by inspecting real logs, files and backups for leakage; report what was checked.
