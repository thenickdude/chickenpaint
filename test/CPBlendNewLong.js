"use strict";

/*
 * Exhaustively check that CPBlendNew.js computes exactly the same results as CPBlend.js, for every possible input
 * to each blend mode's per-channel formula (see test/lib/BlendFormulaCases.js for what's covered). Like
 * test/CPBlendNew.js, this only runs while CPBlendNew.js differs from CPBlend.js.
 *
 * This takes several minutes. test/CPBlendNew.js runs the same checks on a subset of the layer alphas onto a
 * transparent fusion, so to run just the quick checks:
 *
 *   node_modules/.bin/mocha test/CPBlendNew.js
 *
 * Add --grep to limit this file to particular modes, e.g. --grep "CPBlendNewLong.*softLight".
 */

import CPBlend from "../js/engine/CPBlend.js";
import {formulaBlendModes, checkLayerAlphaExpressions, BlendFormulaInputs} from "./lib/BlendFormulaCases.js";
import {isCPBlendNewInstalled} from "./lib/CPBlendNewInstalled.js";

// CPBlendNew.js only exists while a generator change is being evaluated, so it can't be a static import
const CPBlendNew = isCPBlendNewInstalled() ? (await import("../js/engine/CPBlendNew.js")).default : null;

if (isCPBlendNewInstalled()) {
	describe("CPBlendNewLong", function () {
		describe("has per-channel formulas identical to CPBlend for every input", function () {
			let inputs;

			before(function () {
				inputs = new BlendFormulaInputs();
			});

			after(function () {
				inputs = null;
			});

			it("layer alpha expressions", function () {
				checkLayerAlphaExpressions(CPBlend, CPBlendNew);
			});

			for (let mode of formulaBlendModes(CPBlend)) {
				it(mode + " onto opaque fusion (16.7M inputs)", function () {
					inputs.checkOntoOpaqueFusion(CPBlend, CPBlendNew, mode);
				});

				it(mode + " onto transparent fusion (4.3G inputs)", function () {
					this.timeout(5 * 60 * 1000);
					inputs.checkOntoTransparentFusion(CPBlend, CPBlendNew, mode);
				});
			}
		});
	});
}
