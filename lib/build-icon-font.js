// Builds an icon font and its SCSS from a project file listing SVG icons.
//
//   node codegenerator/build-icon-font.js <font.json> <output dir>
//
// Writes <fileName>.scss and <fileName>.{svg,ttf,woff,woff2,eot} into the
// output directory. See IconFontBuilder.js for the project file format.

import { writeFile } from "node:fs/promises";
import path from "node:path";
import { buildProject } from "./IconFontBuilder.js";

const [projectFile, outDir] = process.argv.slice(2);
if (!projectFile || !outDir) {
    console.error("Usage: node codegenerator/build-icon-font.js <font.json> <output dir>");
    process.exit(1);
}

try {
    const result = await buildProject(projectFile);

    await writeFile(path.join(outDir, result.project.fileName + ".scss"), result.scss);
    for (const [name, data] of Object.entries(result.fonts)) {
        await writeFile(path.join(outDir, name), data);
    }
} catch (err) {
    console.error(err.message);
    process.exit(1);
}
