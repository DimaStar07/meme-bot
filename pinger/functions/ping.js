// Cloudflare Pages Function: meme-bot pinger.
//
// Why: GitHub Actions cron does not fire for this repo (verified: */5 probe in
// two repos produced zero runs). This endpoint is hit by an external scheduler
// every 30 minutes and dispatches the post-joke workflow.
//
// Route:
//   GET /ping?key=<PING_KEY>          -> dispatch now
//   GET /                             -> health text (no secret needed)
//
// Env vars (Pages project settings, plain_text is enough):
//   GH_TOKEN  - GitHub PAT, needs "Actions: write" (classic: repo)
//   GH_REPO   - "DimaStar07/meme-bot"
//   GH_WORKFLOW - "post-joke.yml"
//   PING_KEY  - shared secret for the /ping endpoint

const DEFAULTS = {
  repo: "DimaStar07/meme-bot",
  workflow: "post-joke.yml",
  ref: "main",
};

async function dispatch(env, reason) {
  const repo = env.GH_REPO || DEFAULTS.repo;
  const workflow = env.GH_WORKFLOW || DEFAULTS.workflow;
  const url = `https://api.github.com/repos/${repo}/actions/workflows/${workflow}/dispatches`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.GH_TOKEN}`,
      accept: "application/vnd.github+json",
      "user-agent": "meme-ping",
      "content-type": "application/json",
    },
    body: JSON.stringify({ ref: DEFAULTS.ref }),
  });
  const body = await res.text();
  const line = `${new Date().toISOString()} dispatch(${reason}) -> ${res.status} ${body.slice(0, 200)}`;
  console.log(line);
  return { status: res.status, line };
}

export async function onRequestGet({ request, env }) {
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
}
