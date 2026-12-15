// Builds a single self-contained index.html for hosting as a claude.ai artifact.
import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
const out = await build({
  entryPoints: ["artifact/entry.tsx"], bundle: true, minify: true, write: false, format: "iife",
  jsx: "automatic", target: "es2020", define: { "process.env.NODE_ENV": '"production"' }, legalComments: "none",
});
const js = out.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
const css = readFileSync("src/styles.css", "utf8");
const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Human x Lab CRM</title>
<meta name="claude:search" content="Human x Lab client relationship and project management app. Team members sign in with role-based access (administrator, manager, staff, viewer) to manage clients, an enquiry pipeline board, quotations, projects with milestones, follow-ups, support requests, reports and CSV export. Green and white business dashboard, like a small CRM.">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap">
<style>${css}</style></head><body><div id="root"><div class="center"><p class="muted">Loading Human x Lab…</p></div></div>
<script>${js}</script></body></html>`;
mkdirSync("artifact/dist", { recursive: true });
writeFileSync("artifact/dist/index.html", html);
console.log("artifact/dist/index.html", (html.length / 1024).toFixed(0) + " KB");
