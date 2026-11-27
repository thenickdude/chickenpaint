import {readFileSync, existsSync} from "fs";
import {fileURLToPath} from "url";
import path from "path";

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/* So we can only run tests when there's actually a new CPBlend to compare with */
export function isCPBlendNewInstalled() {
	const
		blendOldFn = path.join(REPO_ROOT, "js/engine/CPBlend.js"),
		blendNewFn = path.join(REPO_ROOT, "js/engine/CPBlendNew.js");

	return existsSync(blendNewFn) && readFileSync(blendOldFn, "utf8") !== readFileSync(blendNewFn, "utf8");
}
