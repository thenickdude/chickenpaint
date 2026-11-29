"use strict";

/*
 * Validate that every generated blend function in CPBlendNew.js produces exactly the same result as its counterpart
 * in CPBlend.js.
 *
 * When changing BlendGenerator.js, keep CPBlend.js generated from the previous proven revision of the generator, and
 * generate the proposed version into CPBlendNew.js (make js/engine/CPBlendNew.js).

 *
 * Each blend mode's per-channel formula is also checked on every possible input (see test/lib/BlendFormulaCases.js),
 * except that only a few layer alphas are tried onto a transparent fusion. test/CPBlendNewLong.js tries all of them
 * (takes several minutes); npm test runs both, or run this file on its own for just the quick checks.
 * For performance comparisons see test/blending/new/benchmark.js.
 */

import CPBlend from "../js/engine/CPBlend.js";
import {
	generatedBlendFunctionNames, describeBlendFunction, BlendFunctionInputs, assertSameBytes, EDGE_CASE_VALUES
} from "./lib/BlendFunctionCases.js";
import {formulaBlendModes, checkLayerAlphaExpressions, BlendFormulaInputs} from "./lib/BlendFormulaCases.js";
import {isCPBlendNewInstalled, REPO_ROOT} from "./lib/CPBlendNewInstalled.js";

import assert from "assert";
import {execFileSync} from "child_process";
import {readFileSync} from "fs";
import path from "path";

// CPBlendNew.js only exists while a generator change is being evaluated, so it can't be a static import
const CPBlendNew = isCPBlendNewInstalled() ? (await import("../js/engine/CPBlendNew.js")).default : null;

const
	// Must be at least 9^4 pixels so that every combination of edge-case values fits
	EDGE_CASE_DIMENSION = 96,
	PAINTING_DIMENSION = 128,
	PAINTING_TRANSPARENT_LAYER_ALPHAS = [0, 1, 37, 50, 98, 99];

/**
 * Run the blend function from each module on identical inputs and check the outputs are byte-identical.
 *
 * @param {string} name
 * @param {string} dataset
 * @param {int} dimension
 * @param {int[]|null} layerAlphas - null to use every legal layer alpha
 * @param {boolean} opaqueMask - Overwrite the mask with 255s (to hit the "fully opaque" branches)
 * @returns {int} number of cases checked
 */
function checkMatches(name, dataset, dimension, layerAlphas, opaqueMask) {
	const
		description = describeBlendFunction(name),
		oldInputs = new BlendFunctionInputs(description, dimension, dimension).fill(dataset, 1234),
		newInputs = new BlendFunctionInputs(description, dimension, dimension).fill(dataset, 1234);

	if (opaqueMask) {
		oldInputs.mask.data.fill(255);
		newInputs.mask.data.fill(255);
	}

	let cases = 0;

	for (let layerAlpha of description.opaqueLayer ? [100] : layerAlphas || oldInputs.legalLayerAlphas()) {
		for (let rect of oldInputs.rects()) {
			oldInputs.reset();
			newInputs.reset();

			oldInputs.call(CPBlend[name], layerAlpha, rect);
			newInputs.call(CPBlendNew[name], layerAlpha, rect);

			for (let [what, oldData, newData] of [
				["fusion", oldInputs.fusion.data, newInputs.fusion.data],
				["layer", oldInputs.layer.data, newInputs.layer.data]
			]) {
				assertSameBytes(
					`${name}: ${what} differs (dataset ${dataset}, layerAlpha ${layerAlpha}, rect ${JSON.stringify(rect)}`
						+ `${opaqueMask ? ", opaque mask" : ""})`,
					oldData, newData
				);
			}

			cases++;
		}
	}

	return cases;
}

if (isCPBlendNewInstalled()) {
	describe("CPBlendNew", function () {
		const names = generatedBlendFunctionNames(CPBlend);

		it("is generated from the current BlendGenerator.js", function () {
			this.timeout(2000);

			const generate = (...args) => execFileSync(process.execPath, ["codegenerator/BlendGenerator.js", ...args], {
				cwd: REPO_ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024
			});

			assert(generate() === readFileSync(path.join(REPO_ROOT, "js/engine/CPBlendNew.js"), "utf8"),
				"js/engine/CPBlendNew.js is stale, run: make js/engine/CPBlendNew.js");
		});

		it("has the same set of blend functions as CPBlend", function () {
			assert.deepStrictEqual(generatedBlendFunctionNames(CPBlendNew), names);
			assert(names.length > 100, `only found ${names.length} blend functions`);
		});

		describe("produces identical results to CPBlend", function () {
			for (let name of names) {
				const description = describeBlendFunction(name);

				it(name, function () {
					this.timeout(20000);

					let cases = 0;

					// Every legal layer alpha, on images containing every combination of edge-case values
					cases += checkMatches(name, "edgeCases", EDGE_CASE_DIMENSION, null, false);

					if (description.signature === "masked") {
						cases += checkMatches(name, "edgeCases", EDGE_CASE_DIMENSION, null, true);
					}

					// Realistic layers (runs of transparent/opaque pixels, feathered masks)
					cases += checkMatches(name, "painting", PAINTING_DIMENSION, PAINTING_TRANSPARENT_LAYER_ALPHAS, false);

					assert(cases > 0);
				});
			}
		});

		describe("has per-channel formulas identical to CPBlend", function () {
			let inputs;

			before(function () {
				inputs = new BlendFormulaInputs();
			});

			after(function () {
				inputs = null;
			});

			it("for every layer alpha expression input", function () {
				checkLayerAlphaExpressions(CPBlend, CPBlendNew);
			});

			for (let mode of formulaBlendModes(CPBlend)) {
				it(mode, function () {
					this.timeout(20000);

					inputs.checkOntoOpaqueFusion(CPBlend, CPBlendNew, mode);
					// Every layer alpha onto a transparent fusion would take minutes, see CPBlendNewLong.js
					inputs.checkOntoTransparentFusion(CPBlend, CPBlendNew, mode, EDGE_CASE_VALUES);
				});
			}
		});
	});
}
