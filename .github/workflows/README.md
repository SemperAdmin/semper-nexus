# GitHub Actions Workflows

Automated deployment and data-fetch workflows for the Nexus repository.

## Available workflows

### `deploy-proxy-server.yml`

Deploys the proxy server to Render when changes land in `proxy-server/`.

**Triggers:**
- Push to `main` or `master` affecting `proxy-server/**`
- Manual trigger via Actions UI

### `update-fa-checklists.yml`

Refreshes the built-in data files every two days and commits them. After a data commit it calls `deploy-cloudgov.yml` with that commit, so the cloud.gov copy gets the same data. See [docs/DATA-REFRESH.md](../../docs/DATA-REFRESH.md).

### `keep-alive.yml`

Optional ping to the proxy server to defeat Render free-tier cold starts.

## Required repository secrets

After AI integrations were removed, the secret surface is small:

| Secret | Purpose | Required |
|--------|---------|----------|
| `GITHUB_TOKEN` | Feedback widget issue creation (proxy server env) | Optional |
| `RENDER_API_KEY` | Render API-based deployments (auto-deploy works without it) | Optional |
| `RENDER_SERVICE_ID` | Pair with `RENDER_API_KEY` | Optional |
| `CF_USERNAME`, `CF_PASSWORD` | cloud.gov space-deployer service account used by `deploy-cloudgov.yml`, both when started by hand and when called after a data commit. The sandbox purge deletes the account about every 90 days; until a new pair is stored, the cloud.gov deploy fails and so does the Update Static Data run that called it | For cloud.gov deploys |
| `BOT_DEPLOY_KEY` | Deploy key the data job pushes its data commit with. Stored as a secret of the `bot-push` environment, not as a repository secret | For `update-fa-checklists.yml` |

Note: `GITHUB_TOKEN` here refers to a manually-issued PAT used by the proxy server at runtime, not the automatic `${{ secrets.GITHUB_TOKEN }}` injected into workflow context.

## Adding a secret

1. Repository -> Settings -> Secrets and variables -> Actions
2. Click **New repository secret**
3. Enter name and value
4. Save

## Quick start: Render auto-deploy without Actions

Render's GitHub integration auto-deploys on push to `main` without any workflow file. This is the simplest path. The `deploy-proxy-server.yml` workflow exists for cases where you want explicit Action-triggered deploys with additional pre-deploy steps.

## Manual local deployment

```bash
cd proxy-server
export GITHUB_TOKEN="your_pat_here"
npm install
npm start
```

## Troubleshooting

**Workflow failed:** Check the Actions tab for logs.

**Secret not found:** Confirm exact name match in repository settings.

**Render deployment skipped:** Ensure file changes are under `proxy-server/**` to trigger the path filter.

## Reference

- [GitHub Actions documentation](https://docs.github.com/en/actions)
- [Render documentation](https://render.com/docs)
