// Builds proxy/src/past_files.js: the hash of every version of each guarded game file in this branch's git history, so a
// page still on an old cached version isn't taken for edited files (PROXY.md, "Tripwires"). Run from anywhere in the repo:
//   node proxy/tools/build-past-files.js
// The Worker learns the live version by itself; rerun this now and then (a new week is a good time) to cover the gaps.

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { execFileSync } = require("child_process");

const root = path.resolve(__dirname, "../..");
const git = (args, encoding) => execFileSync("git", args, { cwd: root, encoding, maxBuffer: 1 << 30 });
const guard = fs.readFileSync(path.join(root, "proxy/src/guard.js"), "utf8");
const files = guard.match(/GUARD_FILES = new Set\(\[([^\]]+)\]/)[1].match(/"[^"]+"/g).map((f) => f.slice(1, -1));

const out = {};
let total = 0;
for (const file of files) {
    // --raw lines read ":mode mode old new status": the fifth field is the blob that commit left the file as.
    const blobs = new Set(git(["log", "--format=", "--raw", "--no-abbrev", "--no-renames", "--", file], "utf8")
        .split("\n").map((line) => line.split(/\s+/)[3]).filter((id) => id && !/^0+$/.test(id)));
    const hashes = [...blobs].map((id) => crypto.createHash("sha256").update(git(["cat-file", "blob", id])).digest("hex").slice(0, 16));
    out[file] = [...new Set(hashes)].sort().join(" ");
    total += hashes.length;
    console.log(file, hashes.length);
}

const body = "// Made by proxy/tools/build-past-files.js: every version of the guarded game files this repo has held. Don't edit.\n"
    + "export default {\n" + files.map((f) => "    " + JSON.stringify(f) + ": " + JSON.stringify(out[f]) + ",\n").join("") + "};\n";
fs.writeFileSync(path.join(root, "proxy/src/past_files.js"), body);
console.log(total + " versions");
