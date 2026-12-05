# MRK GitHub MCP Server

Standalone Next.js MCP server for GitHub repository operations over Streamable HTTP. This repository is separate from `Meelad5815/mcpserver` (WordPress/Blogger).

## MCP tools

### Repository discovery
- `list_repositories` — list repositories accessible to the configured token.
- `get_repository` — repository metadata, visibility, language, stars, and default branch.
- `list_branches` — list branches and head SHAs.
- `list_commits` — recent commits, optionally scoped to a branch.
- `compare_commits` — compare refs and summarize changed files.
- `search_code` — search indexed code within a repository.

### Issues and pull requests
- `list_issues` — list issues without pull requests.
- `list_pull_requests` — list pull requests and their source/target branches.
- `create_issue` — create a repository issue.
- `create_pull_request` — open a pull request from a feature branch.

### Files and repositories
- `get_file_contents` — read a text file from a branch.
- `create_or_update_file` — create or update a UTF-8 text file.
- `create_branch` — create a branch from an existing branch.
- `create_repository` — create a repository for the authenticated GitHub user.

## Local development

```bash
npm install
npm run typecheck
npm run build
npm run dev
```

## Deploy to Vercel

1. Import `https://github.com/Meelad5815/mrk-github-mcp` into Vercel.
2. Use the repository root as the Root Directory.
3. Configure server-side environment variables for Production and Preview:
   - `MCP_API_KEY`: long random secret used for direct Bearer authentication.
   - `GITHUB_TOKEN`: fine-grained GitHub personal access token, limited to only the repositories and permissions required.
   - `OAUTH_SIGNING_SECRET`: random secret of at least 32 characters.
   - `GITHUB_OAUTH_CLIENT_ID` and `GITHUB_OAUTH_CLIENT_SECRET`: GitHub OAuth App credentials, when using OAuth.
   - `GITHUB_OAUTH_ALLOWED_LOGIN`: GitHub login allowed to use the OAuth flow (for this account, `Meelad5815`).
4. Deploy and check `/api/health`; MCP endpoint is `/api/mcp`.

Never commit real tokens or paste them into public chat. Use the least-privilege GitHub token permissions required by the tools you enable. The MCP endpoint requires authentication; do not disable it to work around client compatibility issues.
