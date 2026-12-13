# Conductor setup

Conductor stores these repository settings in the app. Local and organization
cloud workspaces do not read `.conductor/settings.toml`. Keep script logic in
this repository and configure the commands below through Conductor Settings.
Merging this file does not update app settings.

## Scripts

- Setup: `PORTFOLIO_BOOTSTRAP_CONFIGURE_HOOKS=0 bash scripts/bootstrap-worktree.sh`.
  The prefix keeps setup from changing the shared hooks configuration
  (`core.hooksPath`); the `.githooks/post-checkout` hook still bootstraps new
  worktrees.
- Archive: `/bin/bash "$HOME/.local/share/chezmoi/tools/conductor-archive.sh" || true`
  (BIV-2198).
- Run mode: none.

Do not delete or prune nested worktrees during archive. Preserve their files.
A moved nested linked worktree can retain an old Git registration path. Inspect
its registration after restoration before resuming work; Git repair can affect
other worktrees in the same repository. Use separate Conductor workspaces for
new independent work instead of nesting checkouts in `.context`.

## Preview button

There is one button, Preview. It serves the site on the workspace's assigned
`CONDUCTOR_PORT` and puts it on Bradley's phone or iPad:

```sh
~/.agents/skills/preview/preview.sh run "$CONDUCTOR_PORT" -- npm run preview -- "$CONDUCTOR_PORT"
```

`npm run preview -- <port>` (`scripts/portfolio-preview.mjs`, BIV-2219) is the
server command; `tests/preview.test.mjs` covers it. The bootstrap script reuses
dependencies when its lockfile and Node version match. The preview needs no
credentials (a placeholder API key stands in); opening one sends no chat
message.
