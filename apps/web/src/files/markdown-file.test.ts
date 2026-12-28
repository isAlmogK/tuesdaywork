import { expect, test } from "vitest";
import { liveSafe } from "./live-safe";
import { forSaving, readable, splitFrontMatter } from "./markdown-file";

test("front matter is only a block at the very start", () => {
  expect(splitFrontMatter("---\ntitle: Plan\ntags: [a]\n---\n\n# Plan\n")).toEqual({ front: "title: Plan\ntags: [a]", body: "\n# Plan\n" });
  expect(splitFrontMatter("---\r\ntitle: x\r\n---\r\nhi")).toEqual({ front: "title: x", body: "hi" });
  for (const md of ["# Plan\n\n---\n\nmore\n\n---\n", "---\n\nA rule, then text", "text"]) expect(splitFrontMatter(md)).toEqual({ front: null, body: md });
});

test("front matter reads as a block of its own", () => {
  expect(readable("---\ntitle: x\n---\n# Hi")).toBe("```yaml\ntitle: x\n```\n\n# Hi");
  expect(readable("# Hi")).toBe("# Hi");
});

test("ordinary Markdown is safe in the Live editor, whatever its style", () => {
  const ordinary = [
    "", "# Title\n\nSome *emphasis*, __strong__ and `code`.\n",
    "Title\n=====\n\n* one\n* two\n    * deep\n\n1. a\n2. b\n",
    "- [ ] todo\n- [x] done\n",
    "| a | b |\n|---|:-:|\n| 1 | 2 |\n",
    "```ts\nconst a = 1 < 2;\n```\n\n> quote\n\n***\n",
    "[a file](./other.md), [link](https://example.com) and ![alt](https://example.com/a.png)\n",
    "One line\nand the next, with a & b, 2 * 3 and snake_case_name.\n",
    "```sh\nif [[ -n $a_b$c ]]; then echo $$; fi\n```\n\nUse `[[ x ]]` here.\n",
    "It costs $5, or $50 a year.\n",
  ];
  for (const md of ordinary) expect(liveSafe(md), md).toBe(true);
  expect(liveSafe("# A\r\n\r\ntext\r\n")).toBe(true);
});

test("what the Live editor would drop or change isn't safe", () => {
  const risky = [
    "---\ntitle: x\n---\n\n# Hi\n",
    "<details><summary>More</summary>\n\nhidden\n\n</details>\n",
    "text <!-- a note --> more\n",
    "Press <kbd>K</kbd>.\n",
    "A note[^1].\n\n[^1]: The note.\n",
    "[//]: # (a hidden note)\n\ntext\n",
    "text\n\n[unused]: https://b.example\n",
    "> [!NOTE]\n> Read this.\n",
    "$$\nx_1 + y_2\n$$\n",
    "The rate $r_1 * r_2$ is fixed.\n",
    "See [[Wiki Link]].\n",
  ];
  for (const md of risky) expect(liveSafe(md), md).toBe(false);
});

test("an edit keeps the file's line endings and its last line break", () => {
  expect(forSaving("a\nb\n", "x\r\ny\r\n")).toBe("a\r\nb\r\n");
  expect(forSaving("a\r\nb\n", "x\r\ny")).toBe("a\r\nb\r\n");
  expect(forSaving("a\nb", "x\r\n")).toBe("a\r\nb\r\n");
  expect(forSaving("a\nb", "x\ny\n")).toBe("a\nb\n");
  expect(forSaving("a\nb", "x")).toBe("a\nb");
});
