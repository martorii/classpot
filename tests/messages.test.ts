import { describe, expect, it } from "vitest";
import { routing } from "@/i18n/routing";
import en from "@/messages/en.json";
import es from "@/messages/es.json";

/** Lists every text as "Section.key", with the {placeholders} it uses. */
function describeTexts(node: unknown, path = ""): Record<string, string[]> {
  if (typeof node === "string") {
    if (!node.trim()) throw new Error(`Empty text: ${path}`);
    return { [path]: [...node.matchAll(/\{\s*(\w+)/g)].map((match) => match[1]!).sort() };
  }
  return Object.assign(
    {},
    ...Object.entries(node as object).map(([key, value]) => describeTexts(value, path ? `${path}.${key}` : key)),
  );
}

describe("translations", () => {
  it("covers every supported language", () => {
    expect([...routing.locales].sort()).toEqual(["en", "es"]);
  });

  it("has the same texts and placeholders in Spanish and English", () => {
    expect(describeTexts(en)).toEqual(describeTexts(es));
  });
});
