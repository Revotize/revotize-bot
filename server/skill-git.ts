import { spawn } from "node:child_process";
import { lookup } from "node:dns/promises";
import { mkdtempSync, readFileSync, readdirSync, lstatSync, rmSync } from "node:fs";
import { BlockList, isIP } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { SKILL_FILE_MAX_BYTES } from "../shared/skill-md.ts";
import { augmentedPath } from "./env-path.ts";
import type { FetchedSkill } from "./skill-fetch.ts";
import { planSkillFolder, type FolderEntry } from "./skill-folder.ts";

export const GIT_SKILL_LIMITS = { files: 200, bytes: 5 * 1_048_576, ms: 60_000, skills: 100, depth: 3 };

export interface GitSkillOptions {
  /** Tests only: clone from file:// fixtures, skipping the host check. */
  allowFileUrls?: boolean;
  limits?: Partial<typeof GIT_SKILL_LIMITS>;
  cancel?: AbortSignal;
  resolveHost?: (host: string) => Promise<string[]>;
}

export interface GitSkillSource {
  url: string;
  /** The URL as pasted, tried when the `.git` form fails on a host that does not answer to it. */
  fallbackUrl?: string;
  ref?: string;
  path: string;
  label: string;
}

const PRIVATE = new BlockList();
for (const [net, prefix] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3]] as const) {
  PRIVATE.addSubnet(net, prefix, "ipv4");
}
for (const [net, prefix] of [["::", 127], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]] as const) PRIVATE.addSubnet(net, prefix, "ipv6");

/** Security: a server-side clone must not reach this machine or its private network. */
export function isPrivateAddress(address: string): boolean {
  const host = address.replace(/^\[|\]$/g, "").toLowerCase();
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(host);
  if (mapped) return isPrivateAddress(mapped[1]!);
  const family = isIP(host);
  if (family === 4) return PRIVATE.check(host, "ipv4");
  if (family === 6) return PRIVATE.check(host, "ipv6");
  return host === "localhost" || /\.(?:localhost|local|internal|lan|home\.arpa)$/.test(host) || !host.includes(".");
}

const GITHUB_PATH_HOSTS = new Set(["github.com", "www.github.com", "raw.githubusercontent.com", "skills.sh"]);

/** A URL that goes to git rather than the GitHub path: any scheme or scp-style `user@host:path`, off the hosts the GitHub path owns. */
export function looksLikeGitSource(input: string): boolean {
  const text = input.trim();
  if (/^[\w.-]+@[\w.-]+:/.test(text)) return true;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) return false;
  return !URL.canParse(text) || !GITHUB_PATH_HOSTS.has(new URL(text).hostname.toLowerCase());
}

const BAD_SEGMENT = (part: string) => part === "." || part === ".." || part.startsWith("-");

export function parseGitSkillSource(input: string, options: Pick<GitSkillOptions, "allowFileUrls"> = {}): GitSkillSource | { error: string } {
  const text = input.trim();
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { error: "paste an https:// git repository URL" };
  }
  const file = options.allowFileUrls === true && url.protocol === "file:";
  if (url.protocol !== "https:" && !file) return { error: "only https:// git URLs can be installed — not ssh, file or plain http" };
  if (url.username || url.password) return { error: "remove the user name or password from the git URL" };
  if (!file && isPrivateAddress(url.hostname)) return { error: "that git host is on a private network" };
  let fragment: string;
  try {
    fragment = decodeURIComponent(url.hash.slice(1));
  } catch {
    return { error: "that git URL's #folder does not decode" };
  }
  let pathname = url.pathname.replace(/\/+$/, "");
  let ref: string | undefined;
  let path = fragment;
  const browse = browsedFolder(pathname);
  if (browse) {
    pathname = browse.repo;
    try {
      ref = decodeURIComponent(browse.ref);
      path = [decodeURIComponent(browse.rest).replace(/(?:^|\/)SKILL\.md$/i, ""), fragment].filter(Boolean).join("/");
    } catch {
      return { error: "that git URL's folder does not decode" };
    }
  }
  const parts = path.split("/").filter(Boolean);
  if (parts.some(BAD_SEGMENT) || (ref !== undefined && (!ref || BAD_SEGMENT(ref) || /[\s~^:?*[\\]/.test(ref)))) {
    return { error: "that git URL names a folder or branch that cannot be read" };
  }
  if (!pathname || pathname === "/") return { error: "that git URL names no repository" };
  const clone = new URL(url.href);
  clone.hash = "";
  clone.search = "";
  clone.pathname = pathname;
  const label = `${file ? "" : clone.host}${pathname.replace(/\.git$/, "")}`;
  const bare = clone.href;
  if (!file && !pathname.endsWith(".git") && !pathname.includes("/_git/")) clone.pathname = `${pathname}.git`;
  return { url: clone.href, ...(clone.href !== bare ? { fallbackUrl: bare } : {}), ...(ref ? { ref } : {}), path: parts.join("/"), label };
}

/**
 * Web-page links into a repository, as each forge lays them out:
 * GitLab `/-/tree|blob|raw/<ref>/…`, Gitea and Codeberg `/src|raw/branch|tag|commit/<ref>/…`,
 * Bitbucket `/src|raw/<ref>/…`, and `/tree|blob/<ref>/…` elsewhere.
 */
const BROWSE_PATTERNS = [
  /^(.+?)\/-\/(?:tree|blob|raw)\/([^/]+)(?:\/(.*))?$/,
  /^(.+?)\/(?:src|raw)\/(?:branch|tag|commit)\/([^/]+)(?:\/(.*))?$/,
  /^(.+?)\/(?:src|raw)\/([^/]+)(?:\/(.*))?$/,
  /^(.+?)\/(?:tree|blob)\/([^/]+)(?:\/(.*))?$/,
];

function browsedFolder(pathname: string): { repo: string; ref: string; rest: string } | null {
  for (const pattern of BROWSE_PATTERNS) {
    const match = pattern.exec(pathname);
    if (match) return { repo: match[1]!, ref: match[2]!, rest: match[3] ?? "" };
  }
  return null;
}

async function defaultResolve(host: string): Promise<string[]> {
  return (await lookup(host, { all: true })).map((entry) => entry.address);
}

class GitError extends Error {}

/** The environment git runs in: the server's full program PATH, as every other CLI it starts gets, with prompts off. */
export function gitEnvironment(path: string = augmentedPath()): NodeJS.ProcessEnv {
  return { ...process.env, PATH: path, GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "", SSH_ASKPASS: "", GIT_LFS_SKIP_SMUDGE: "1", GIT_LITERAL_PATHSPECS: "1", GIT_CONFIG_NOSYSTEM: "1", LC_ALL: "C" };
}

function runGit(args: string[], cwd: string, signal: AbortSignal, watch?: () => string | null): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn("git", args, { cwd, stdio: ["ignore", "pipe", "pipe"], windowsHide: true, env: gitEnvironment() });
    const out: Buffer[] = [];
    let err = "";
    let failure: Error | null = null;
    const stop = (error: Error) => {
      failure ??= error;
      child.kill("SIGKILL");
    };
    const abort = () => stop(new GitError(signal.reason instanceof Error && signal.reason.name === "TimeoutError" ? "the git clone took too long" : "the import was cancelled"));
    if (signal.aborted) abort();
    signal.addEventListener("abort", abort, { once: true });
    const timer = watch ? setInterval(() => { const problem = watch(); if (problem) stop(new GitError(problem)); }, 200) : undefined;
    child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => { if (err.length < 4000) err += chunk.toString("utf8"); });
    child.on("error", (error) => stop(new GitError(`git could not start: ${error.message}`)));
    child.on("close", (code) => {
      signal.removeEventListener("abort", abort);
      if (timer) clearInterval(timer);
      if (failure) reject(failure);
      else if (code !== 0) reject(new GitError(`git ${args.find((arg) => !arg.startsWith("-") && !arg.includes("=")) ?? ""} failed: ${err.trim().split("\n").at(-1) ?? code}`));
      else resolve(Buffer.concat(out).toString("utf8"));
    });
  });
}

function folderBytes(dir: string): number {
  let total = 0;
  const stack = [dir];
  while (stack.length) {
    const here = stack.pop()!;
    let names: string[];
    try { names = readdirSync(here); } catch { continue; }
    for (const name of names) {
      try {
        const stat = lstatSync(join(here, name));
        if (stat.isDirectory()) stack.push(join(here, name));
        else total += stat.size;
      } catch {}
    }
  }
  return total;
}

interface TreeEntry { mode: string; type: string; path: string }

function parseLsTree(output: string): TreeEntry[] {
  return output.split("\0").filter(Boolean).flatMap((line) => {
    const match = /^(\d+) (\w+) [0-9a-f]+\t(.*)$/s.exec(line);
    return match ? [{ mode: match[1]!, type: match[2]!, path: match[3]! }] : [];
  });
}

/** The folders under `base` holding a SKILL.md, shallowest first, none inside another. */
export function skillDirsIn(paths: readonly string[], base: string, maxDepth: number): string[] {
  const prefix = base ? `${base}/` : "";
  const dirs = paths
    .filter((path) => path.startsWith(prefix) && (path === `${prefix}SKILL.md` || path.endsWith("/SKILL.md")))
    .map((path) => path.slice(0, -"SKILL.md".length).replace(/\/$/, ""))
    .filter((dir) => (dir === base ? 0 : dir.slice(prefix.length).split("/").length) <= maxDepth)
    .sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b));
  if (dirs.includes(base)) return [base];
  const found: string[] = [];
  for (const dir of dirs) if (!found.some((outer) => dir.startsWith(`${outer}/`))) found.push(dir);
  return found;
}

/** Clones a skill, or a repository of skills, from any https git host into a temporary folder and reads it back. */
export async function fetchSkillsFromGit(input: string, options: GitSkillOptions = {}): Promise<{ skills: FetchedSkill[] } | { error: string }> {
  const limits = { ...GIT_SKILL_LIMITS, ...options.limits };
  const source = parseGitSkillSource(input, options);
  if ("error" in source) return source;
  const timeout = AbortSignal.timeout(limits.ms);
  const signal = options.cancel ? AbortSignal.any([timeout, options.cancel]) : timeout;
  const file = source.url.startsWith("file:");
  if (!file) {
    const host = new URL(source.url).hostname;
    let addresses: string[];
    try {
      addresses = await (options.resolveHost ?? defaultResolve)(host);
    } catch {
      return { error: `could not find the git host ${host}` };
    }
    if (!addresses.length || addresses.some(isPrivateAddress)) return { error: "that git host is on a private network" };
  }
  const root = mkdtempSync(join(tmpdir(), "omb-skill-git-"));
  const repo = join(root, "repo");
  // The pack and the checkout both sit on disk, so the watchdog allows twice the budget plus room for trees.
  const diskCap = limits.bytes * 2 + 4 * 1_048_576;
  const watch = () => (folderBytes(root) > diskCap ? `that repository is larger than ${Math.round(limits.bytes / 1_048_576)} MB` : null);
  try {
    const protocols = ["-c", "protocol.allow=never", "-c", "protocol.https.allow=always", ...(file ? ["-c", "protocol.file.allow=always"] : [])];
    const hardening = ["-c", "http.followRedirects=false", "-c", "core.hooksPath=/dev/null", "-c", "submodule.recurse=false", "-c", "core.fsmonitor=false"];
    const clone = (url: string) => runGit([...protocols, ...hardening, "clone", "--quiet", "--depth", "1", "--filter=blob:none", "--no-checkout", "--single-branch",
      ...(source.ref ? ["--branch", source.ref] : []), "--", url, repo], root, signal, watch);
    try {
      await clone(source.url);
    } catch (error) {
      if (!source.fallbackUrl || signal.aborted) throw error;
      rmSync(repo, { recursive: true, force: true });
      await clone(source.fallbackUrl).catch(() => { throw error; });
    }
    const tree = parseLsTree(await runGit(["ls-tree", "-r", "-z", "--full-tree", "HEAD"], repo, signal));
    const dirs = skillDirsIn(tree.filter((entry) => entry.type === "blob").map((entry) => entry.path), source.path, limits.depth).slice(0, limits.skills);
    if (!dirs.length) return { error: "no SKILL.md found there — paste a skill folder or a repo with skill folders" };
    const inside = (path: string) => dirs.some((dir) => !dir || path.startsWith(`${dir}/`));
    const wanted = tree.filter((entry) => inside(entry.path));
    const blobs = wanted.filter((entry) => entry.type === "blob" && entry.mode !== "120000");
    if (blobs.length > limits.files) return { error: `those skills hold more than ${limits.files} files — paste a single skill folder instead` };
    await runGit([...protocols, ...hardening, "checkout", "--quiet", "HEAD", "--", ...blobs.map((entry) => entry.path)], repo, signal, watch);
    let total = 0;
    const skills: FetchedSkill[] = [];
    for (const dir of dirs) {
      const prefix = dir ? `${dir}/` : "";
      const entries: Array<FolderEntry & { executable: boolean }> = wanted
        .filter((entry) => entry.path.startsWith(prefix))
        .map((entry) => {
          const path = entry.path.slice(prefix.length);
          const kind = entry.type === "commit" ? "submodule" : entry.mode === "120000" ? "link" : "file";
          const size = kind === "file" ? lstatSync(join(repo, entry.path)).size : 0;
          return { path, kind, size, executable: entry.mode === "100755" };
        });
      const { take, skipped } = planSkillFolder(entries);
      if (take[0]?.path !== "SKILL.md") return { error: `no SKILL.md in ${dir || "the repository root"}` };
      if (take[0].size > SKILL_FILE_MAX_BYTES) return { error: `SKILL.md is larger than ${SKILL_FILE_MAX_BYTES / 1024}KB` };
      const files = take.map((entry) => {
        const stat = lstatSync(join(repo, prefix + entry.path));
        if (!stat.isFile()) throw new GitError(`${entry.path} is not a plain file`);
        total += stat.size;
        if (total > limits.bytes) throw new GitError(`those skills are larger than ${Math.round(limits.bytes / 1_048_576)} MB — paste a single skill folder instead`);
        return { path: entry.path, content: readFileSync(join(repo, prefix + entry.path)), executable: Boolean(entry.executable) };
      });
      const ref = source.ref ? `@${source.ref}` : "";
      skills.push({ source: `${source.label}${ref}/${dir}`.replace(/\/$/, ""), files, skipped });
    }
    return { skills };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
