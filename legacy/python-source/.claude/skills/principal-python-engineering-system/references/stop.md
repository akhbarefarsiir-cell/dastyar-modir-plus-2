# Stop conditions
Stop and ask before doing any of these (describe the action, the risk, and a safer option):
- Deleting/overwriting data, files you didn't create, volumes, DBs, backups (rm -rf, DROP, TRUNCATE, docker volume rm, git clean -fdx).
- Irreversible or hard-to-reverse migrations; any migration against production.
- git push --force, rewriting history, resetting or discarding uncommitted changes you didn't make.
- Deploying or restarting production services; changing production configuration.
- Touching secrets: reading, rotating, printing or moving tokens/keys/passwords; changing deploy keys.
- Changing authentication, authorization, or admin/superadmin lists.
- Installing or running remote scripts (curl | sh) or software from unreviewed sources.
- Actions that cost money or hit rate-limited third parties at scale (bulk sends, paid APIs).
- Changes outside the files named in the plan, or a plan that grew beyond the original request.
- A dirty working tree with unrelated user changes in files you need to edit.
- A failing check you cannot explain after two distinct hypotheses.
Never proceed on the assumption that the user "probably wants it".
