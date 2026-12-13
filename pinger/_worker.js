// Cloudflare Pages advanced-mode worker: meme-bot pinger.
//
// Why: GitHub Actions cron does not fire for this repo (verified: a */5 probe in
// two repositories produced zero scheduled runs). An external scheduler hits
// this endpoint every 30 minutes and dispatches the post-joke workflow through
// the GitHub API, which works reliably.
//
// Routes:
//   GET /                        -> health text, no secret
//   GET /ping?key=<PING_KEY>     -> dispatch post-joke now
//
// Env vars (Pages project -> Settings -> Variables, plain_text is enough):
//   GH_TOKEN     - GitHub PAT with Actions: write (classic scope: repo)
//   GH_REPO      - "DimaStar07/meme-bot"
//   GH_WORKFLOW  - "post-joke.yml"
//   PING_KEY     - shared secret for /ping

const DEFAULTS = {
  repo: "DimaStar07/meme-bot",
  workflow: "post-joke.yml",
  ref: "main",
};

// A post run must not start more often than this. External uptime checkers can
// only be set to fixed short intervals (5 min is the usual free tier), so the
// throttle lives here instead of in the scheduler config.
const MIN_GAP_MIN = 25;

async function lastRunAt(env) {
  const repo = env.GH_REPO || DEFAULTS.repo;
  const workflow = env.GH_WORKFLOW || DEFAULTS.workflow;
  try {
    const r = await fetch(
      `https://api.github.com/repos/${repo}/actions/workflows/${workflow}/runs?per_page=1`,
      {
        headers: {
          authorization: `Bearer ${env.GH_TOKEN}`,
          accept: "application/vnd.github+json",
          "user-agent": "meme-ping",
        },
      }
    );
    const j = await r.json();
    const at = j?.workflow_runs?.[0]?.created_at;
    return at ? new Date(at) : null;
  } catch {
    return null;
  }
}

async function dispatch(env, reason) {
  const repo = env.GH_REPO || DEFAULTS.repo;
  const workflow = env.GH_WORKFLOW || DEFAULTS.workflow;

  const prev = await lastRunAt(env);
  if (prev) {
    const ageMin = (Date.now() - prev.getTime()) / 60000;
    const required = Number(env.MIN_GAP_MIN || MIN_GAP_MIN);
    if (ageMin < required) {
      const line = `${new Date().toISOString()} skip(${reason}) last run ${ageMin.toFixed(1)} min ago < ${required}`;
      console.log(line);
      return { status: 204, line, skipped: true };
    }
  }

  const res = await fetch(
    `https://api.github.com/repos/${repo}/actions/workflows/${workflow}/dispatches`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${env.GH_TOKEN}`,
        accept: "application/vnd.github+json",
        "user-agent": "meme-ping",
        "content-type": "application/json",
      },
      body: JSON.stringify({ ref: DEFAULTS.ref }),
    }
  );
  const body = await res.text();
  const line = `${new Date().toISOString()} dispatch(${reason}) -> ${res.status} ${body.slice(0, 200)}`;
  console.log(line);
  return { status: res.status, line };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/" || url.pathname === "") {
      return new Response(
        "meme-ping is alive. Hit /ping?key=... to dispatch the post workflow.\n",
        { headers: { "content-type": "text/plain; charset=utf-8" } }
      );
    }

    if (url.pathname !== "/ping") {
      return new Response("not found\n", { status: 404 });
    }
    if (!env.PING_KEY || url.searchParams.get("key") !== env.PING_KEY) {
      return new Response("forbidden\n", { status: 403 });
    }

    const result = await dispatch(env, url.searchParams.get("reason") || "external");
    return new Response(result.line + "\n", {
      status: result.status === 204 ? 200 : 502,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  },
};
