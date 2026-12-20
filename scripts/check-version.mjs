// Modified by imyanshi for Archery Pro, based on nixing178/dbx-plugin-archery v0.1.0.
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const version = JSON.parse(read("package.json")).version;
const manifest = JSON.parse(read("manifest.json"));
const mainGo = read("backend/main.go");

const problems = [];
if (manifest.version !== version) {
  problems.push(`manifest.json version=${manifest.version} != package.json ${version}`);
}
if (!mainGo.includes(`Version:      "${version}"`)) {
  problems.push(`backend/main.go Version is not ${version}`);
}
if (!mainGo.includes(`ID:           "${manifest.id}"`)) {
  problems.push(`backend/main.go plugin ID is not ${manifest.id}`);
}

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`version check ok: ${version}`);

const store = JSON.parse(read(".dbx-store.json"));
const rpc = read("backend/internal/rpc/service.go");
const provider = manifest.contributions.find(item => item.type === "connection-provider");
const workbench = manifest.contributions.find(item => item.type === "workbench");
if (!rpc.includes('pluginID    = "' + manifest.id + '"') ||
    provider.id !== manifest.id + ".connection" || provider.workbench !== workbench.id ||
    workbench.id !== manifest.id + ".workbench" ||
    store.source !== manifest.source || store.homepage !== manifest.homepage ||
    manifest.source !== "https://github.com/" + manifest.publisher + "/" + JSON.parse(read("package.json")).name) {
  throw new Error("Plugin identity differs between manifest, store, backend or package");
}
