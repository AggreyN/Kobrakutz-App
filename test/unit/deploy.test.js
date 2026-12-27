// What does Vercel publish? It serves every file it's sent, so .vercelignore is a list of what's allowed.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ignore from "ignore"; // the same package Vercel uses to read .vercelignore

const root = new URL("../../", import.meta.url);
const read = (file) => fs.readFileSync(new URL(file, root), "utf8");
const rules = ignore().add(read(".vercelignore"));
const files = (dir) => fs.readdirSync(new URL(dir, root), { recursive: true }).map((f) => dir + f).filter((f) => fs.statSync(new URL(f, root)).isFile());
const pages = fs.readdirSync(root).filter((f) => f.endsWith(".html"));

test("private files are never uploaded", () => {
  for (const file of ["SETUP.md", "README.md", "supabase/schema.sql", "supabase/update-2.sql", ".env.local", ".env.example",
    "CampusPlug 5-week team plan.pdf", "some new notes.docx", "new-folder/clients.csv", "lib/schedule.test.js", "test/api/fixes.test.js"]) {
    assert.equal(rules.ignores(file), true, `${file} would be public`);
  }
});

test("everything the app needs is uploaded", () => {
  const needed = [...files("api/"), ...files("lib/").filter((f) => !f.endsWith(".test.js")), ...files("js/"), ...files("css/"), ...files("icons/"),
    ...fs.readdirSync(root).filter((f) => f.endsWith(".html")), "images/kobra.jpg", "sw.js", "manifest.webmanifest", "package.json", "vercel.json"];
  for (const file of needed) assert.equal(rules.ignores(file), false, `${file} is missing from the site`);
});

test("the browser code has no secret key in it", () => {
  for (const file of files("js/")) assert.doesNotMatch(read(file), /sb_secret_|service_role/, file);
});

test("update-3.sql matches schema.sql, so old and new databases behave the same", () => {
  const update = read("supabase/update-3.sql");
  const shared = update.slice(update.indexOf("-- Limits how many"), update.indexOf("-- Tells Supabase's API")).trim();
  assert.ok(shared.length > 500 && read("supabase/schema.sql").includes(shared));
});

test("pages follow the security policy: no inline scripts, no outside scripts", () => {
  const policy = JSON.parse(read("vercel.json")).headers[0].headers.find((h) => h.key === "Content-Security-Policy").value;
  assert.match(policy, /script-src 'self';/);
  for (const page of pages) {
    const html = read(page);
    assert.doesNotMatch(html, /\son[a-z]+=/i, `${page} has an inline handler`);
    for (const [, attributes, code] of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
      assert.equal(code.trim(), "", `${page} has an inline script`);
      const src = attributes.match(/src="(\/js\/[^"]+)"/)?.[1];
      assert.ok(src && fs.existsSync(new URL(`.${src}`, root)), `${page} loads ${attributes}`);
    }
  }
});

test("every file the offline app saves exists", () => {
  for (const [, file] of read("sw.js").match(/SHELL = \[([\s\S]*?)\]/)[1].matchAll(/"\/([^"]+)"/g)) assert.ok(fs.existsSync(new URL(file, root)), file);
});
