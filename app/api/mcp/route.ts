import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { verifyPayload } from "../../../lib/oauth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function token() {
  const value = process.env.GITHUB_TOKEN;
  if (!value) throw new Error("Server configuration missing: GITHUB_TOKEN");
  return value;
}

function repoPath(owner: string, repo: string) {
  return "/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(repo);
}

async function gh(path: string, init: RequestInit = {}) {
  const response = await fetch("https://api.github.com" + path, {
    ...init,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: "Bearer " + token(),
      "X-GitHub-Api-Version": "2022-11-28",
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    },
    cache: "no-store",
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = typeof data.message === "string" ? data.message : response.statusText;
    throw new Error("GitHub API " + response.status + ": " + message);
  }
  return data;
}

const textResult = (value: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }],
});

function createServer() {
  const server = new McpServer({ name: "MRK GitHub MCP", version: "2.0.0" });

  server.tool(
    "list_repositories",
    "List repositories accessible to the configured GitHub token.",
    { visibility: z.enum(["all", "public", "private"]).default("all"), per_page: z.number().int().min(1).max(100).default(30) },
    async ({ visibility, per_page }) => {
      const data = await gh("/user/repos?visibility=" + visibility + "&per_page=" + per_page + "&sort=updated");
      return textResult(data.map((r: any) => ({
        name: r.full_name, description: r.description, private: r.private,
        default_branch: r.default_branch, url: r.html_url, updated_at: r.updated_at,
      })));
    },
  );

  server.tool(
    "get_repository",
    "Get repository metadata, settings, default branch, and language information.",
    { owner: z.string().min(1), repo: z.string().min(1) },
    async ({ owner, repo }) => {
      const r = await gh(repoPath(owner, repo));
      return textResult({
        full_name: r.full_name, description: r.description, private: r.private,
        visibility: r.visibility, default_branch: r.default_branch, language: r.language,
        stars: r.stargazers_count, forks: r.forks_count, open_issues: r.open_issues_count,
        archived: r.archived, html_url: r.html_url, updated_at: r.updated_at,
      });
    },
  );

  server.tool(
    "list_branches",
    "List branches in a repository, including each branch head SHA and protection status.",
    { owner: z.string().min(1), repo: z.string().min(1), per_page: z.number().int().min(1).max(100).default(50) },
    async ({ owner, repo, per_page }) => {
      const data = await gh(repoPath(owner, repo) + "/branches?per_page=" + per_page);
      return textResult(data.map((b: any) => ({ name: b.name, commit_sha: b.commit?.sha, protected: b.protected })));
    },
  );

  server.tool(
    "list_commits",
    "List recent commits for a repository or a specific branch.",
    { owner: z.string().min(1), repo: z.string().min(1), branch: z.string().optional(), per_page: z.number().int().min(1).max(100).default(20) },
    async ({ owner, repo, branch, per_page }) => {
      const query = new URLSearchParams({ per_page: String(per_page) });
      if (branch) query.set("sha", branch);
      const data = await gh(repoPath(owner, repo) + "/commits?" + query.toString());
      return textResult(data.map((c: any) => ({
        sha: c.sha, message: c.commit?.message, author: c.commit?.author?.name,
        date: c.commit?.author?.date, url: c.html_url,
      })));
    },
  );

  server.tool(
    "compare_commits",
    "Compare two branches, tags, or commit SHAs and summarize changed files.",
    { owner: z.string().min(1), repo: z.string().min(1), base: z.string().min(1), head: z.string().min(1) },
    async ({ owner, repo, base, head }) => {
      const data = await gh(repoPath(owner, repo) + "/compare/" + encodeURIComponent(base) + "..." + encodeURIComponent(head));
      return textResult({
        status: data.status, ahead_by: data.ahead_by, behind_by: data.behind_by,
        total_commits: data.total_commits,
        files: (data.files ?? []).map((f: any) => ({
          filename: f.filename, status: f.status, additions: f.additions,
          deletions: f.deletions, changes: f.changes,
        })),
      });
    },
  );

  server.tool(
    "search_code",
    "Search indexed code in a repository using GitHub code search syntax.",
    { owner: z.string().min(1), repo: z.string().min(1), query: z.string().min(1), per_page: z.number().int().min(1).max(100).default(20) },
    async ({ owner, repo, query, per_page }) => {
      const q = "repo:" + owner + "/" + repo + " " + query;
      const data = await gh("/search/code?q=" + encodeURIComponent(q) + "&per_page=" + per_page);
      return textResult({
        total_count: data.total_count,
        items: (data.items ?? []).map((f: any) => ({
          name: f.name, path: f.path, sha: f.sha, url: f.html_url,
          repository: f.repository?.full_name,
        })),
      });
    },
  );

  server.tool(
    "list_issues",
    "List repository issues. Pull requests are excluded from the result.",
    { owner: z.string().min(1), repo: z.string().min(1), state: z.enum(["open", "closed", "all"]).default("open"), per_page: z.number().int().min(1).max(100).default(30) },
    async ({ owner, repo, state, per_page }) => {
      const data = await gh(repoPath(owner, repo) + "/issues?state=" + state + "&per_page=" + per_page);
      return textResult(data.filter((i: any) => !i.pull_request).map((i: any) => ({
        number: i.number, title: i.title, state: i.state, labels: i.labels?.map((l: any) => l.name),
        created_at: i.created_at, updated_at: i.updated_at, url: i.html_url,
      })));
    },
  );

  server.tool(
    "list_pull_requests",
    "List pull requests in a repository, including head and base branches.",
    { owner: z.string().min(1), repo: z.string().min(1), state: z.enum(["open", "closed", "all"]).default("open"), per_page: z.number().int().min(1).max(100).default(30) },
    async ({ owner, repo, state, per_page }) => {
      const data = await gh(repoPath(owner, repo) + "/pulls?state=" + state + "&per_page=" + per_page);
      return textResult(data.map((p: any) => ({
        number: p.number, title: p.title, state: p.state, draft: p.draft,
        head: p.head?.ref, base: p.base?.ref, created_at: p.created_at, url: p.html_url,
      })));
    },
  );

  server.tool(
    "create_pull_request",
    "Create a pull request from a feature branch into a base branch.",
    { owner: z.string().min(1), repo: z.string().min(1), title: z.string().min(1), head: z.string().min(1), base: z.string().min(1).default("main"), body: z.string().optional(), draft: z.boolean().default(false) },
    async ({ owner, repo, title, head, base, body, draft }) => {
      const data = await gh(repoPath(owner, repo) + "/pulls", {
        method: "POST",
        body: JSON.stringify({ title, head, base, body, draft }),
      });
      return textResult({ number: data.number, title: data.title, state: data.state, draft: data.draft, url: data.html_url, head: data.head?.ref, base: data.base?.ref });
    },
  );

  server.tool(
    "get_file_contents",
    "Read a text file from a GitHub repository branch.",
    { owner: z.string().min(1), repo: z.string().min(1), path: z.string().min(1), ref: z.string().optional() },
    async ({ owner, repo, path, ref }) => {
      const query = ref ? "?ref=" + encodeURIComponent(ref) : "";
      const data = await gh(repoPath(owner, repo) + "/contents/" + path.split("/").map(encodeURIComponent).join("/") + query);
      if (Array.isArray(data) || data.type !== "file") throw new Error("Path is not a single file.");
      const content = data.encoding === "base64"
        ? Buffer.from(data.content.replace(/\n/g, ""), "base64").toString("utf8")
        : data.content;
      return textResult({ path: data.path, sha: data.sha, size: data.size, content });
    },
  );

  server.tool(
    "create_or_update_file",
    "Create or update a UTF-8 text file. For updates, provide the existing file SHA. Commits directly to the chosen branch.",
    { owner: z.string().min(1), repo: z.string().min(1), path: z.string().min(1), content: z.string(), message: z.string().min(1), branch: z.string().optional(), sha: z.string().optional() },
    async ({ owner, repo, path, content, message, branch, sha }) => {
      const body: Record<string, string> = { message, content: Buffer.from(content, "utf8").toString("base64") };
      if (branch) body.branch = branch;
      if (sha) body.sha = sha;
      const data = await gh(repoPath(owner, repo) + "/contents/" + path.split("/").map(encodeURIComponent).join("/"), { method: "PUT", body: JSON.stringify(body) });
      return textResult({ path: data.content?.path, commit: data.commit?.html_url, sha: data.content?.sha });
    },
  );

  server.tool(
    "create_branch",
    "Create a branch from an existing branch.",
    { owner: z.string().min(1), repo: z.string().min(1), branch_name: z.string().min(1), base_branch: z.string().default("main") },
    async ({ owner, repo, branch_name, base_branch }) => {
      const base = await gh(repoPath(owner, repo) + "/git/ref/heads/" + encodeURIComponent(base_branch));
      const data = await gh(repoPath(owner, repo) + "/git/refs", {
        method: "POST",
        body: JSON.stringify({ ref: "refs/heads/" + branch_name, sha: base.object.sha }),
      });
      return textResult({ branch: data.ref, sha: data.object.sha });
    },
  );

  server.tool(
    "create_issue",
    "Create an issue in a GitHub repository.",
    { owner: z.string().min(1), repo: z.string().min(1), title: z.string().min(1), body: z.string().optional() },
    async ({ owner, repo, title, body }) => {
      const data = await gh(repoPath(owner, repo) + "/issues", { method: "POST", body: JSON.stringify({ title, body }) });
      return textResult({ number: data.number, title: data.title, url: data.html_url });
    },
  );

  server.tool(
    "create_repository",
    "Create a repository for the authenticated GitHub user.",
    { name: z.string().regex(/^[A-Za-z0-9_.-]{1,100}$/), description: z.string().optional(), private: z.boolean().default(true), auto_init: z.boolean().default(true) },
    async ({ name, description, private: isPrivate, auto_init }) => {
      const data = await gh("/user/repos", { method: "POST", body: JSON.stringify({ name, description, private: isPrivate, auto_init }) });
      return textResult({ name: data.full_name, private: data.private, url: data.html_url, default_branch: data.default_branch });
    },
  );

  return server;
}

export async function POST(request: Request) {
  const expected = process.env.MCP_API_KEY;
  if (!expected) return Response.json({ error: "Server is not configured: MCP_API_KEY is missing." }, { status: 503 });

  const authorization = request.headers.get("authorization") || "";
  let authorized = authorization === "Bearer " + expected;
  if (!authorized && authorization.startsWith("Bearer ")) {
    const payload = verifyPayload<{ typ: string; login: string; scope: string; exp: number }>(authorization.slice(7));
    const allowedLogin = (process.env.GITHUB_OAUTH_ALLOWED_LOGIN || "").toLowerCase();
    authorized = Boolean(payload && payload.typ === "access" && payload.scope === "github" && payload.login?.toLowerCase() === allowedLogin && allowedLogin);
  }

  if (!authorized) {
    const metadata = new URL("/.well-known/oauth-protected-resource", request.url).toString();
    return Response.json({ error: "Unauthorized" }, {
      status: 401,
      headers: { "Cache-Control": "no-store", "WWW-Authenticate": `Bearer resource_metadata="${metadata}"` },
    });
  }

  const server = createServer();
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  try {
    await server.connect(transport);
    return await transport.handleRequest(request);
  } catch (error) {
    console.error("MCP request failed", error);
    return Response.json({ error: "MCP request failed" }, { status: 500 });
  } finally {
    await transport.close().catch(() => {});
    await server.close().catch(() => {});
  }
}

export async function GET() {
  return Response.json({ error: "Use authenticated Streamable HTTP POST for MCP requests." }, { status: 405, headers: { Allow: "POST" } });
}
export async function DELETE() {
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}
