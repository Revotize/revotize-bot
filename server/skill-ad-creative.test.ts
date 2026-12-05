import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadBundledSkills, selectBundledSkills } from "./skill-library.ts";

describe("ad-creative skill guide", () => {
  const skills = loadBundledSkills(join(process.cwd(), "skills"));
  const guide = skills.find((skill) => skill.manifest.id === "ad-creative")?.instructions ?? "";
  const ids = (text: string) => selectBundledSkills(text, [], skills).map((skill) => skill.manifest.id);

  it("mounts when a bot is asked for ads", () => {
    for (const text of ["Make an ad for our summer sale", "We need Facebook ads for the launch", "draft Meta ads for the new app",
      "creatives for my Instagram ads", "Write three hook angles and a pre-lander", "paid social for Q3", "design an advertisement for the cafe"]) {
      expect(ids(text), text).toContain("ad-creative");
    }
  });

  it("stays out of words that only contain ad", () => {
    for (const text of ["read copy of the contract", "load image from disk", "upload campaign results to the drive", "the lead creative director",
      "an address for the invoice", "download the metadata", "an inadvertent change", "make a video ad about shoes", "spread the cost"]) {
      expect(ids(text), text).not.toContain("ad-creative");
    }
  });

  it("covers placements, Meta's text limits, compliance and a matching pre-lander", () => {
    for (const needle of ["generate_image", "`1:1`", "`9:16`", "`16:9`", "1200x628", "at most 6 words", "125 characters", "at most 40 characters",
      "at most 30 characters", "before-and-after", "personal attribute", "fake buttons", "pre-lander", "headline word for word", "show_html"]) {
      expect(guide, needle).toContain(needle);
    }
    expect(guide.split("\n").length).toBeLessThanOrEqual(95);
    expect(guide).not.toMatch(/\b(engines?|servers?)\b/i);
  });

  it("names no trigger that a common word contains", () => {
    const manifest = JSON.parse(readFileSync(join(process.cwd(), "skills", "ad-creative", "manifest.json"), "utf8")) as { triggerTerms: string[] };
    for (const term of manifest.triggerTerms) expect(term, term).not.toMatch(/^ad (copy|image|campaign|creative)/);
  });
});
