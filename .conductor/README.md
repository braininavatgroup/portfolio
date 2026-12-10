# Conductor setup and actions

Conductor stores these repository settings in the app. Local and organization
cloud workspaces do not read `.conductor/settings.toml`. Keep script logic in
this repository and configure the commands below through Conductor Settings.
Merging this file does not update app settings.

## Scripts

- Setup: `PORTFOLIO_BOOTSTRAP_CONFIGURE_HOOKS=0 bash scripts/bootstrap-worktree.sh`.
- Archive: leave empty. Conductor removes the ordinary worktree and preserves
  `.context`. No hook here owns resources outside the workspace.
- Run mode: `concurrent`.

Do not delete or prune nested worktrees during archive. Preserve their files.
A moved nested linked worktree can retain an old Git registration path. Inspect
its registration after restoration before resuming work; Git repair can affect
other worktrees in the same repository. Use separate Conductor workspaces for
new independent work instead of nesting checkouts in `.context`.

## Actions

Local previews use the assigned `CONDUCTOR_PORT`; cloud previews register their
fixed port with Conductor. Phone previews are local-only and use Tailscale.
Keep all HTTP servers bound to loopback.

### website-preview (default)

Available in: local. Icon: `globe`.

```sh
npm run dev -- --host 127.0.0.1 --port "${CONDUCTOR_PORT:?Conductor did not allocate a local port}" --strictPort
```

### website-cloud-preview

Available in: cloud. Icon: `cloud`.

```sh
conductor preview set --port 5173 && npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

### website-phone-preview

Available in: local. Icon: `smartphone`.

```sh
~/.agents/skills/preview/preview.sh run "${CONDUCTOR_PORT:?Conductor did not allocate a local port}" -- npm run dev -- --host 127.0.0.1 --port "${CONDUCTOR_PORT:?Conductor did not allocate a local port}" --strictPort
```

### repository-check

Available in: local, cloud. Icon: `test-tube`.

```sh
npm test
```

The setup command does not change the shared Git hooks configuration. The
bootstrap script reuses dependencies when its lockfile and Node version match.
Development previews retain their existing API-key requirement; opening a
preview is not a request to send a chat message.
