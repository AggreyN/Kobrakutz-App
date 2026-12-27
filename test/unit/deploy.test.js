// What does Vercel publish? It serves every file it's sent, so .vercelignore is a list of what's allowed.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ignore from "ignore"; // the same package Vercel uses to read .vercelignore

const root = new URL("../../", import.meta.url);
const read = (file) => fs.readFileSync(new URL(file, root), "utf8");
const rules = ignore().add(read(".vercelignore"));
const files = (dir) => fs.readdirSync(new URL(dir, root)).map((f) => dir + f);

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

test("update-2.sql matches schema.sql, so old and new databases behave the same", () => {
  const update = read("supabase/update-2.sql").split("\n").slice(2).join("\n").trim();
  assert.ok(read("supabase/schema.sql").includes(update));
});
