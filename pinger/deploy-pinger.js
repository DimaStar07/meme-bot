// Deploy the meme-bot pinger to a Cloudflare Pages project.
//
// Uses an account API token that has Pages:Edit. Workers Scripts permission is
// NOT required: Pages accepts an advanced-mode worker (_worker.js) through its
// own deployments endpoint, which is exactly what this script does.
//
// Usage:
//   node deploy-pinger.js
// Reads ../../secrets/cloudflare.json -> { account_id, api_token }.
const fs = require("node:fs");
const path = require("node:path");

const PROJECT = "meme-ping";
const CF = JSON.parse(
  fs.readFileSync(path.join(__dirname, "..", "..", "..", "secrets", "cloudflare.json"), "utf8").replace(/^\uFEFF/, "")
);
const ACC = CF.account_id;
const AUTH = { Authorization: "Bearer " + CF.api_token };
const API = `https://api.cloudflare.com/client/v4/accounts/${ACC}/pages/projects`;

// GitHub PAT with Actions: write. Not stored in cloudflare.json on purpose.
const GH_TOKEN = process.env.GH_TOKEN || "";
if (!/^gh[pousr]_[A-Za-z0-9]{20,}$/.test(GH_TOKEN)) {
  console.error("[error] set GH_TOKEN env var to a GitHub PAT with Actions: write");
  process.exit(1);
}

// Change this to invalidate the old URL; the scheduler points at it.
const PING_KEY = process.env.PING_KEY || "meme-" + require("node:crypto").randomBytes(12).toString("hex");

async function api(url, init) {
  const r = await fetch(url, init);
  const j = await r.json().catch(() => null);
  return { status: r.status, ok: r.ok && !!(j && j.success), j };
}

async function ensureProject() {
  const list = await api(API, { headers: AUTH });
  if (!list.ok) throw new Error("cannot list Pages projects: " + JSON.stringify(list.j && list.j.errors));
  if ((list.j.result || []).some((p) => p.name === PROJECT)) return false;
  const r = await api(API, {
    method: "POST",
    headers: { ...AUTH, "Content-Type": "application/json" },
    body: JSON.stringify({ name: PROJECT, production_branch: "main" }),
  });
  if (!r.ok) throw new Error("cannot create project: " + JSON.stringify(r.j && r.j.errors));
  return true;
}

async function setVars() {
  const r = await api(`${API}/${PROJECT}`, {
    method: "PATCH",
    headers: { ...AUTH, "Content-Type": "application/json" },
    body: JSON.stringify({
      deployment_configs: {
        production: {
          env_vars: {
            GH_TOKEN: { type: "plain_text", value: GH_TOKEN },
            GH_REPO: { type: "plain_text", value: "DimaStar07/meme-bot" },
            GH_WORKFLOW: { type: "plain_text", value: "post-joke.yml" },
            PING_KEY: { type: "plain_text", value: PING_KEY },
          },
        },
      },
    }),
  });
  if (!r.ok) throw new Error("cannot set vars: " + JSON.stringify(r.j && r.j.errors));
}

async function deploy() {
  const code = fs.readFileSync(path.join(__dirname, "_worker.js"), "utf8");
  const B = "----meme" + Date.now();
  const manifest = JSON.stringify({ "_worker.js": { size: Buffer.byteLength(code) } });
  const body =
    `--${B}\r\nContent-Disposition: form-data; name="branch"\r\n\r\nmain\r\n` +
    `--${B}\r\nContent-Disposition: form-data; name="manifest"\r\nContent-Type: application/json\r\n\r\n${manifest}\r\n` +
    `--${B}\r\nContent-Disposition: form-data; name="_worker.js"; filename="_worker.js"\r\nContent-Type: application/javascript+module\r\n\r\n${code}\r\n` +
    `--${B}--\r\n`;
  const r = await api(`${API}/${PROJECT}/deployments`, {
    method: "POST",
    headers: { ...AUTH, "Content-Type": "multipart/form-data; boundary=" + B },
    body,
  });
  if (!r.ok) throw new Error("deploy failed: " + JSON.stringify(r.j && r.j.errors));
  return r.j.result.url;
}

(async () => {
  console.log(`project ${PROJECT}: ${(await ensureProject()) ? "created" : "exists"}`);
  await setVars();
  console.log("deployed:", await deploy());
  console.log("PING_URL=https://" + PROJECT + ".pages.dev/ping?key=" + PING_KEY);
})();
