// One double-click puts the server online for the STAGING site (Start-AshenDuel-Server.bat on the user's Desktop runs this):
//   1. starts the server, unless it is running already   2. opens a Cloudflare tunnel, which gets a new address every time
//   3. posts that address as data/server.json on staging's main, where js/net-colyseus.js looks for it
// Never touches production, nor the files and the branch in this folder: the commit is made beside them. Closing the window ends all of it.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url)), LOCAL = "http://127.0.0.1:2567", FILE = "data/server.json";
const STAGING = "https://github.com/phillukin/soulsgame-staging.git", SITE = "https://phillukin.github.io/soulsgame-staging/";
const first = (...paths) => paths.find((p) => existsSync(p));
const GIT = first("C:/Program Files/Git/cmd/git.exe") ?? "git";
const CLOUDFLARED = first("C:/Program Files (x86)/cloudflared/cloudflared.exe", "C:/Program Files/cloudflared/cloudflared.exe") ?? "cloudflared";
const say = (text) => console.log(`[${new Date().toLocaleTimeString()}] ${text}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const children = new Set();
let ending = false;

function stop(code = 0) {
  ending = true;
  for (const c of children) c.kill();
  process.exit(code);
}
for (const signal of ["SIGINT", "SIGBREAK", "SIGHUP"]) process.on(signal, () => stop());

async function answers(url) {
  try {
    const res = await fetch(`${url}/health`, { signal: AbortSignal.timeout(5000) });
    return res.ok && (await res.json()).game === "ashen-duel";
  } catch {
    return false;
  }
}
async function waitFor(url, seconds) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(1000)) if (await answers(url)) return true;
  return false;
}
function run(file, args, options = {}) {
  const c = spawn(file, args, { cwd: here, ...options });
  children.add(c);
  c.on("exit", () => children.delete(c));
  c.on("error", (e) => { say(`Cannot start ${file}: ${e.message}`); stop(1); });
  return c;
}

/** Two of these at once would post two addresses, and closing one would leave a dead one behind. Holding a port says "I am here". */
function onlyOne() {
  return new Promise((done) => {
    const s = createServer().once("error", () => { say("This is running already in another window. Use that one, or close it first."); stop(1); });
    s.listen(2568, "127.0.0.1", done);
  });
}
/** A server from another window may be closed at any time: then start one here. The tunnel stays as it is. */
async function watchServer() {
  for (let missed = 0; missed < 2; await sleep(3000)) missed = (await answers(LOCAL)) ? 0 : missed + 1;
  say("The server in the other window has gone.");
  await startServer();
}
async function startServer() {
  if (await answers(LOCAL)) { say("The server is running already, using that one."); watchServer(); return; }
  say("Starting the server...");
  const c = run(process.execPath, ["--import", "tsx", "src/index.ts"], { stdio: "inherit", env: { ...process.env, PORT: "2567", HOST: "127.0.0.1" } });
  c.on("exit", () => { if (!ending) { say("The server has stopped. See the message above."); stop(1); } });
  if (!(await waitFor(LOCAL, 30))) { say("The server did not start."); stop(1); }
}

/** Resolves to the tunnel's address and its process. */
function openTunnel() {
  return new Promise((done, fail) => {
    say("Opening the tunnel...");
    const c = run(CLOUDFLARED, ["tunnel", "--no-autoupdate", "--url", LOCAL], { stdio: ["ignore", "ignore", "pipe"] });
    let text = "", url = "";
    const late = setTimeout(() => { c.kill(); fail(new Error("no address came within 45 seconds")); }, 45_000);
    c.stderr.on("data", (d) => { // keep reading: a full pipe would stall it
      if (url) return;
      text += d;
      if (!/Registered tunnel connection/.test(text)) return;
      url = /https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/.exec(text)?.[0] ?? "";
      if (url) { clearTimeout(late); done({ url, c }); }
    });
    c.on("exit", () => { clearTimeout(late); fail(new Error(`cloudflared ended: ${text.trim().split("\n").pop() ?? ""}`)); });
  });
}

function git(args, input, env) {
  return execFileSync(GIT, args, { cwd: join(here, ".."), input, env: { ...process.env, ...env }, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }).trim();
}
/** One commit on top of staging's main that changes nothing but data/server.json. */
function post(url) {
  const index = join(tmpdir(), `ashen-duel-index-${process.pid}`), env = { GIT_INDEX_FILE: index };
  const who = ["-c", "user.name=Ashen Duel Server", "-c", "user.email=noreply@anthropic.com"];
  for (let n = 1; ; n++) {
    try {
      git(["fetch", "--quiet", STAGING, "main"]);
      const top = git(["rev-parse", "FETCH_HEAD"]), blob = git(["hash-object", "-w", "--stdin"], `${JSON.stringify({ url })}\n`);
      git(["read-tree", top], undefined, env);
      git(["update-index", "--add", "--cacheinfo", `100644,${blob},${FILE}`], undefined, env);
      const commit = git([...who, "commit-tree", git(["write-tree"], undefined, env), "-p", top, "-m", "Server address for staging (posted by go-online.mjs)"]);
      git(["push", "--quiet", STAGING, `${commit}:refs/heads/main`]);
      return;
    } catch (e) {
      if (n === 3) throw new Error(String(e.stderr || e.message).trim());
    } finally {
      rmSync(index, { force: true });
    }
  }
}
async function posted(url) {
  for (const end = Date.now() + 240_000; Date.now() < end; await sleep(5000)) {
    try {
      const res = await fetch(`${SITE}${FILE}?t=${Date.now()}`, { signal: AbortSignal.timeout(8000) });
      if (res.ok && (await res.json()).url === url) return true;
    } catch { /* try again */ }
  }
  return false;
}

await onlyOne();
await startServer();
for (let fails = 0; ; ) {
  try {
    const { url, c } = await openTunnel(), closed = new Promise((r) => c.on("exit", r));
    say(`Tunnel open: ${url}`);
    say("Telling the staging site, this takes about a minute...");
    post(url);
    if (!(await posted(url))) say("The staging site has not shown the new address yet. It may need a few more minutes.");
    else if (!(await waitFor(url, 30))) say("Posted, but this PC cannot reach the tunnel yet. Others may already.");
    else say(`ONLINE. Play at ${SITE}`);
    say("Keep this window open and the PC awake. Close the window to go offline.");
    fails = 0;
    await closed;
    say("The tunnel has closed. Opening a new one...");
  } catch (e) {
    say(`Problem: ${e.message}`);
    if (++fails === 5) { say("Giving up after 5 tries."); stop(1); }
    for (const k of children) if (k.spawnfile === CLOUDFLARED) k.kill();
  }
  await sleep(5000);
}
