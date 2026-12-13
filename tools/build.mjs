import { build } from "esbuild";
import { copyFile, mkdir, rename, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const dist = new URL("../dist/", import.meta.url);

// Compile in memory first so a compilation failure leaves the served files intact.
const result = await build({
  absWorkingDir: root,
  entryPoints: ["src/app.js", "src/styles.css"],
  outdir: "dist",
  bundle: true,
  minify: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  charset: "utf8",
  legalComments: "none",
  write: false,
  logLevel: "info"
});

await mkdir(dist, { recursive: true });

// Rename each completed file into place; publish HTML last.
for (const output of result.outputFiles) {
  const temporary = `${output.path}.tmp`;
  try {
    await writeFile(temporary, output.contents);
    await rename(temporary, output.path);
  } finally {
    await rm(temporary, { force: true });
  }
}

for (const name of ["favicon.svg", "index.html"]) {
  const temporary = new URL(`${name}.tmp`, dist);
  try {
    await copyFile(new URL(`../src/${name}`, import.meta.url), temporary);
    await rename(temporary, new URL(name, dist));
  } finally {
    await rm(temporary, { force: true });
  }
}

console.log("Built dist/: index.html, favicon.svg, app.js, styles.css");
