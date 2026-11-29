// Based on icomoon-build, Copyright (c) 2013 Joe Hu, under the MIT License:
//
// Permission is hereby granted, free of charge, to any person obtaining a copy of
// this software and associated documentation files (the "Software"), to deal in
// the Software without restriction, including without limitation the rights to
// use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
// the Software, and to permit persons to whom the Software is furnished to do so,
// subject to the following conditions:
//
// The above copyright notice and this permission notice shall be included in all
// copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS
// FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
// COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
// IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
// CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

// Builds an icon font (SVG, TTF, WOFF, WOFF2, EOT) plus SCSS/LESS/CSS
// stylesheets from a small JSON project file that lists SVG icons by path.
//
// Project file format (paths are relative to the project file):
//
//   {
//     "fontFamily": "ChickenPaint Symbols",
//     "fileName": "ChickenPaint-Symbols",      // optional, default: fontFamily with spaces → "-"
//     "classPrefix": "chickenpaint-icon-",
//     "icons": [
//       { "name": "mask", "code": "e900", "svg": "mask.svg" }
//     ]
//   }
//
// Each SVG is scaled so its viewBox height fills the em; its width follows
// proportionally. Codepoints are explicit so they never shift when icons are
// added, removed or reordered.

import { createReadStream, existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { format } from "node:util";
import { SVGIcons2SVGFontStream } from "svgicons2svgfont";
import svg2ttf from "svg2ttf";
import ttf2woff from "ttf2woff";
import ttf2eot from "ttf2eot";
import wawoff2 from "wawoff2";

const EM_SIZE = 1024;
// Icons fill the whole em, so this puts the baseline 6.25% of the way up the
// icon: the bottom 64 units sit below it. That centres icons against lowercase
// text instead of sitting them on the baseline. Changing it shifts every icon
// vertically in existing pages.
const DESCENT = 64;

const PROJECT_KEYS = new Set(["fontFamily", "fileName", "classPrefix", "icons"]);
const ICON_KEYS = new Set(["name", "code", "svg"]);

function fail(projectFile, message) {
    throw new Error(`${projectFile}: ${message}`);
}

export async function loadProject(projectFile) {
    const raw = JSON.parse(await readFile(projectFile, "utf8"));
    const baseDir = path.dirname(path.resolve(projectFile));

    for (const key of Object.keys(raw)) {
        if (!PROJECT_KEYS.has(key)) {
            fail(projectFile, `unknown key "${key}"`);
        }
    }
    if (typeof raw.fontFamily !== "string" || !raw.fontFamily) {
        fail(projectFile, "\"fontFamily\" must be a non-empty string");
    }
    if (typeof raw.classPrefix !== "string") {
        fail(projectFile, "\"classPrefix\" must be a string");
    }
    if (!Array.isArray(raw.icons) || raw.icons.length === 0) {
        fail(projectFile, "\"icons\" must be a non-empty array");
    }
    const fileName = raw.fileName ?? raw.fontFamily.replace(/\s+/g, "-");

    const names = new Set();
    const codes = new Set();
    const icons = raw.icons.map((icon, i) => {
        const where = `icons[${i}]`;
        for (const key of Object.keys(icon)) {
            if (!ICON_KEYS.has(key)) {
                fail(projectFile, `${where}: unknown key "${key}"`);
            }
        }
        if (typeof icon.name !== "string" || !/^[A-Za-z0-9_-]+$/.test(icon.name)) {
            fail(projectFile, `${where}: "name" must contain only letters, digits, "-" and "_"`);
        }
        if (names.has(icon.name)) {
            fail(projectFile, `${where}: duplicate name "${icon.name}"`);
        }
        names.add(icon.name);

        if (typeof icon.code !== "string" || !/^[0-9a-fA-F]{1,6}$/.test(icon.code)) {
            fail(projectFile, `${where} (${icon.name}): "code" must be a hex string such as "e900"`);
        }
        const code = parseInt(icon.code, 16);
        if (codes.has(code)) {
            fail(projectFile, `${where} (${icon.name}): duplicate code "${icon.code}"`);
        }
        codes.add(code);

        if (typeof icon.svg !== "string") {
            fail(projectFile, `${where} (${icon.name}): "svg" must be a path to an SVG file`);
        }
        const svgPath = path.resolve(baseDir, icon.svg);
        if (!existsSync(svgPath)) {
            fail(projectFile, `${where} (${icon.name}): SVG file not found: ${svgPath}`);
        }
        return { name: icon.name, code, svgPath };
    });

    return { fontFamily: raw.fontFamily, fileName, classPrefix: raw.classPrefix, icons };
}

function buildSvgFont(project, log) {
    return new Promise((resolve, reject) => {
        const fontStream = new SVGIcons2SVGFontStream({
            fontName: project.fontFamily,
            fontId: project.fileName,
            fontHeight: EM_SIZE,
            descent: DESCENT,
            normalize: true, // scale every icon's own height to the em
            round: 1000,
            metadata: "Generated by IconFontBuilder",
            log,
        });
        const chunks = [];
        fontStream.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
        fontStream.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
        fontStream.on("error", reject);

        for (const icon of project.icons) {
            const glyph = createReadStream(icon.svgPath);
            glyph.metadata = { name: icon.name, unicode: [String.fromCodePoint(icon.code)] };
            fontStream.write(glyph);
        }
        fontStream.end();
    });
}

// Converters return typed-array views that may not start at offset 0 of their
// backing ArrayBuffer, so copy exactly the viewed bytes.
function toBuffer(u8) {
    return Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength);
}

const sheetTypeInfo = {
    scss: { varPrefix: "$", mixinPrefixFormat: "@mixin %sclasses" },
    less: { varPrefix: "@", mixinPrefixFormat: ".%sclasses()" },
};

export function buildStylesheet(project, type, withMap = false) {
    const typeInfo = sheetTypeInfo[type];
    if (!typeInfo) {
        throw new Error("Invalid stylesheet type: " + type);
    }
    const prefix = project.classPrefix;
    let declarations = "";
    let mixin = "";
    const mapItems = [];
    for (const { name, code } of project.icons) {
        const hex = code.toString(16);
        declarations += format("%s%s%s-content: \"\\%s\";\n", typeInfo.varPrefix, prefix, name, hex);
        mixin += format("    .%s%s:before { content: %s%s%s-content; }\n", prefix, name, typeInfo.varPrefix, prefix, name);
        mapItems.push(format("'%s': '\\%s'", name, hex));
    }
    let output = "// Script-generated file, do not modify by hand\n\n";
    output += declarations + "\n";
    if (type === "scss" && withMap) {
        output += format("%s%sitem-map: (%s);\n\n", typeInfo.varPrefix, prefix, mapItems.join(", "));
    }
    output += format(typeInfo.mixinPrefixFormat + " {\n", prefix);
    output += mixin;
    output += "}\n";
    return output;
}

export function buildCss(project) {
    const { fontFamily: family, fileName: file, classPrefix: prefix } = project;
    let css = "@font-face {\n";
    css += `  font-family: '${family}';\n`;
    css += `  src: url('fonts/${file}.eot');\n`;
    css += `  src: url('fonts/${file}.eot?#iefix') format('embedded-opentype'),\n`;
    css += `    url('fonts/${file}.woff2') format('woff2'),\n`;
    css += `    url('fonts/${file}.woff') format('woff'),\n`;
    css += `    url('fonts/${file}.ttf') format('truetype'),\n`;
    css += `    url('fonts/${file}.svg#${file}') format('svg');\n`;
    css += "  font-weight: normal;\n  font-style: normal;\n  font-display: block;\n}\n\n";
    css += `[class^="${prefix}"], [class*=" ${prefix}"] {\n`;
    css += `  font-family: '${family}' !important;\n`;
    css += "  speak: never;\n  font-style: normal;\n  font-weight: normal;\n  font-variant: normal;\n";
    css += "  text-transform: none;\n  line-height: 1;\n";
    css += "  -webkit-font-smoothing: antialiased;\n  -moz-osx-font-smoothing: grayscale;\n}\n";
    for (const { name, code } of project.icons) {
        css += `\n.${prefix}${name}:before {\n  content: "\\${code.toString(16)}";\n}\n`;
    }
    return css;
}

/**
 * Build everything for a project file.
 * @returns {Promise<{project, fonts: Object<string, Buffer>, scss: string, scssWithMap: string, less: string, css: string}>}
 */
export async function buildProject(projectFile, { log = (msg) => console.warn(msg) } = {}) {
    const project = await loadProject(projectFile);
    const svg = await buildSvgFont(project, log);

    // Fixed timestamp keeps output byte-for-byte reproducible between runs.
    const ttf = toBuffer(svg2ttf(svg, { ts: 0, description: "Generated by codegenerator/build-icon-font.js" }).buffer);
    const name = project.fileName;
    const fonts = {
        [name + ".svg"]: Buffer.from(svg),
        [name + ".ttf"]: ttf,
        [name + ".woff"]: toBuffer(ttf2woff(ttf)),
        [name + ".woff2"]: Buffer.from(await wawoff2.compress(ttf)),
        [name + ".eot"]: toBuffer(ttf2eot(ttf)),
    };

    return {
        project,
        fonts,
        scss: buildStylesheet(project, "scss"),
        scssWithMap: buildStylesheet(project, "scss", true),
        less: buildStylesheet(project, "less"),
        css: buildCss(project),
    };
}
