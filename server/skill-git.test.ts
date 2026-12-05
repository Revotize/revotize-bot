import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

import { fetchSkillFromSource } from "./skill-fetch.ts";
import { fetchSkillsFromGit, gitEnvironment, isPrivateAddress, looksLikeGitSource, parseGitSkillSource, skillDirsIn } from "./skill-git.ts";
import { skillsLibraryEnabled } from "./skill-library.ts";

const SKILL = (name: string) => `---\nname: ${name}\ndescription: Does ${name} things.\n---\n\n# ${name}\n`;
const roots: string[] = [];
afterAll(() => roots.forEach((root) => rmSync(root, { recursive: true, force: true })));

function bareRepo(files: Record<string, string | Buffer>, branches: Record<string, Record<string, string>> = {}): string {
  const root = mkdtempSync(join(tmpdir(), "skill-git-fixture-"));
  roots.push(root);
  const work = join(root, "work");
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(work, path)), { recursive: true });
    writeFileSync(join(work, path), content);
  }
  const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, stdio: "pipe" });
  git(work, "init", "-q", "-b", "main");
  git(work, "add", "-A");
  git(work, "commit", "-q", "-m", "fixture");
  for (const [branch, changes] of Object.entries(branches)) {
    git(work, "checkout", "-q", "-b", branch, "main");
    for (const [path, content] of Object.entries(changes)) {
      mkdirSync(dirname(join(work, path)), { recursive: true });
      writeFileSync(join(work, path), content);
    }
    git(work, "add", "-A");
    git(work, "commit", "-q", "-m", branch);
  }
  git(root, "clone", "-q", "--bare", work, join(root, "repo.git"));
  return pathToFileURL(join(root, "repo.git")).href;
}

const test = { allowFileUrls: true };
const ok = <T,>(result: { skills: T[] } | { error: string }) => {
  if ("error" in result) throw new Error(result.error);
  return result.skills;
};

describe("git skill URLs", () => {
  it("accepts https repositories, folders and tree links on any host", () => {
    expect(parseGitSkillSource("https://gitlab.com/x/y.git")).toMatchObject({ url: "https://gitlab.com/x/y.git", path: "" });
    expect(parseGitSkillSource("https://gitlab.com/x/y.git")).not.toHaveProperty("fallbackUrl");
    expect(parseGitSkillSource("https://gitlab.com/x/y.git#skills/pdf")).toMatchObject({ url: "https://gitlab.com/x/y.git", path: "skills/pdf" });
  });

  it.each([
    ["https://gitlab.com/gitlab-org/ai/skills", { url: "https://gitlab.com/gitlab-org/ai/skills.git", path: "", fallbackUrl: "https://gitlab.com/gitlab-org/ai/skills" }],
    ["https://gitlab.com/gitlab-org/ai/skills/", { url: "https://gitlab.com/gitlab-org/ai/skills.git", path: "" }],
    ["https://gitlab.com/gitlab-org/ai/skills.git/", { url: "https://gitlab.com/gitlab-org/ai/skills.git", path: "" }],
    ["https://gitlab.com/gitlab-org/ai/skills/-/tree/main/skills/skopeo", { url: "https://gitlab.com/gitlab-org/ai/skills.git", ref: "main", path: "skills/skopeo" }],
    ["https://gitlab.com/gitlab-org/ai/skills/-/tree/main/skills/skopeo?ref_type=heads", { url: "https://gitlab.com/gitlab-org/ai/skills.git", ref: "main", path: "skills/skopeo" }],
    ["https://gitlab.com/gitlab-org/ai/skills/-/blob/main/skills/skopeo/SKILL.md", { url: "https://gitlab.com/gitlab-org/ai/skills.git", ref: "main", path: "skills/skopeo" }],
    ["https://gitlab.com/gitlab-org/ai/skills/-/raw/v1.2/skills/skopeo/SKILL.md", { url: "https://gitlab.com/gitlab-org/ai/skills.git", ref: "v1.2", path: "skills/skopeo" }],
    ["https://gitlab.com/x/y/-/blob/main/SKILL.md", { url: "https://gitlab.com/x/y.git", ref: "main", path: "" }],
    ["https://codeberg.org/x/y/src/branch/dev/a", { url: "https://codeberg.org/x/y.git", ref: "dev", path: "a" }],
    ["https://codeberg.org/x/y/src/tag/v1/a/b/", { url: "https://codeberg.org/x/y.git", ref: "v1", path: "a/b" }],
    ["https://codeberg.org/x/y/raw/branch/dev/a/SKILL.md", { url: "https://codeberg.org/x/y.git", ref: "dev", path: "a" }],
    ["https://bitbucket.org/x/y/src/main/skills/pdf/", { url: "https://bitbucket.org/x/y.git", ref: "main", path: "skills/pdf" }],
    ["https://bitbucket.org/x/y/src/main/skills/pdf/SKILL.md", { url: "https://bitbucket.org/x/y.git", ref: "main", path: "skills/pdf" }],
    ["https://git.example.com/x/y/tree/main/skills", { url: "https://git.example.com/x/y.git", ref: "main", path: "skills" }],
    ["https://dev.azure.com/o/p/_git/r", { url: "https://dev.azure.com/o/p/_git/r", path: "" }],
  ])("reads %s as a clone URL, ref and folder", (input, expected) => {
    expect(parseGitSkillSource(input)).toMatchObject(expected);
  });

  it("refuses other schemes, credentials, private hosts and climbing paths", () => {
    for (const bad of ["http://gitlab.com/x/y.git", "ssh://git@gitlab.com/x/y.git", "file:///tmp/repo.git", "git://gitlab.com/x/y.git",
      "https://user:pw@gitlab.com/x/y.git", "https://localhost/x.git", "https://127.0.0.1/x.git", "https://10.1.2.3/x.git",
      "https://192.168.0.5/x.git", "https://[::1]/x.git", "https://[::ffff:127.0.0.1]/x.git", "https://intranet/x.git",
      "https://git.corp.internal/x.git", "https://gitlab.com/x/y.git#../etc", "https://gitlab.com/x/y/-/tree/--upload-pack=x/a"]) {
      expect(parseGitSkillSource(bad), bad).toHaveProperty("error");
    }
    expect(isPrivateAddress("8.8.8.8")).toBe(false);
    expect(isPrivateAddress("169.254.169.254")).toBe(true);
    expect(looksLikeGitSource("git@gitlab.com:x/y.git")).toBe(true);
    expect(looksLikeGitSource("owner/repo")).toBe(false);
    expect(looksLikeGitSource("https://github.com/a/b/tree/main/skills/../x")).toBe(false);
  });

  it("refuses a public name that resolves to a private address", async () => {
    const result = await fetchSkillsFromGit("https://evil.example.com/x.git", { resolveHost: async () => ["10.0.0.1"] });
    expect(result).toEqual({ error: "that git host is on a private network" });
  });

  it("finds the shallowest skill folders, none inside another", () => {
    expect(skillDirsIn(["skills/a/SKILL.md", "skills/a/inner/SKILL.md", "skills/b/SKILL.md", "x/y/z/w/SKILL.md"], "", 3)).toEqual(["skills/a", "skills/b"]);
    expect(skillDirsIn(["SKILL.md", "skills/a/SKILL.md"], "", 3)).toEqual([""]);
  });
});

describe("cloning skills", () => {
  it("imports one skill folder with its side files", async () => {
    const url = bareRepo({ "skills/pdf/SKILL.md": SKILL("pdf"), "skills/pdf/refs/a.md": "# A\n", "skills/pdf/.secret": "x", "README.md": "# r\n" });
    const [skill, ...rest] = ok(await fetchSkillsFromGit(`${url}#skills/pdf`, test));
    expect(rest).toEqual([]);
    expect(skill!.files.map((file) => file.path).sort()).toEqual(["SKILL.md", "refs/a.md"]);
    expect(skill!.skipped).toContainEqual({ path: ".secret", reason: "hidden" });
  });

  it("imports a skill folder from a browsed branch link", async () => {
    const url = bareRepo({ "skills/pdf/SKILL.md": SKILL("pdf") }, { dev: { "skills/pdf/SKILL.md": SKILL("pdf-dev"), "skills/pdf/extra.md": "# E\n" } });
    for (const link of [`${url}/-/tree/dev/skills/pdf`, `${url}/-/blob/dev/skills/pdf/SKILL.md`]) {
      const [skill, ...rest] = ok(await fetchSkillsFromGit(link, test));
      expect(rest).toEqual([]);
      expect(skill!.source).toMatch(/@dev\/skills\/pdf$/);
      expect(skill!.files.map((file) => file.path).sort()).toEqual(["SKILL.md", "extra.md"]);
      expect(skill!.files.find((file) => file.path === "SKILL.md")!.content.toString()).toContain("name: pdf-dev");
    }
  });

  it("imports every skill in a repository of skills", async () => {
    const url = bareRepo({ "skills/a/SKILL.md": SKILL("a"), "skills/b/SKILL.md": SKILL("b"), ".claude/skills/c/SKILL.md": SKILL("c"), "README.md": "# r\n" });
    const skills = ok(await fetchSkillsFromGit(url, test));
    expect(skills.map((skill) => skill.source.replace(/^.*\/repo\//, "")).sort()).toEqual([".claude/skills/c", "skills/a", "skills/b"]);
  });

  it("goes through fetchSkillFromSource for a non-GitHub URL", async () => {
    const url = bareRepo({ "SKILL.md": SKILL("root") });
    const skills = ok(await fetchSkillFromSource(url, fetch, undefined, undefined, test));
    expect(skills[0]!.files[0]!.content.toString()).toContain("name: root");
    expect(await fetchSkillFromSource(url)).toHaveProperty("error");
  });

  it("stops at the size and file-count caps", async () => {
    const big = bareRepo({ "SKILL.md": SKILL("big"), "data.bin": Buffer.alloc(300_000, 1), "more.bin": Buffer.alloc(300_000, 2) });
    expect(await fetchSkillsFromGit(big, { ...test, limits: { bytes: 400_000 } })).toMatchObject({ error: expect.stringContaining("larger than") });
    const many = bareRepo(Object.fromEntries([["SKILL.md", SKILL("many")], ...Array.from({ length: 12 }, (_, i) => [`f${i}.md`, "x"])]));
    expect(await fetchSkillsFromGit(many, { ...test, limits: { files: 10 } })).toMatchObject({ error: expect.stringContaining("more than 10 files") });
  });

  it("reports a repository with no skill", async () => {
    const url = bareRepo({ "README.md": "# r\n" });
    expect(await fetchSkillsFromGit(url, test)).toMatchObject({ error: expect.stringContaining("no SKILL.md") });
  });
});

describe("OMB_SKILLS_LIBRARY", () => {
  it("turns the library on without config, and leaves the default off", () => {
    expect(skillsLibraryEnabled({}, {})).toBe(false);
    expect(skillsLibraryEnabled({}, { OMB_SKILLS_LIBRARY: "1" })).toBe(true);
    expect(skillsLibraryEnabled({}, { OMB_SKILLS_LIBRARY: "0" })).toBe(false);
    expect(skillsLibraryEnabled({ features: { skillsLibrary: true } }, {})).toBe(true);
  });
});

describe("git's environment", () => {
  it("runs git on the server's program PATH, not only the one it was started with", () => {
    const env = gitEnvironment(["/opt/extra/bin", "/usr/bin"].join(":"));
    expect(env.PATH).toBe("/opt/extra/bin:/usr/bin");
    expect(env.GIT_TERMINAL_PROMPT).toBe("0");
    expect(env.GIT_ASKPASS).toBe("");
  });
});
