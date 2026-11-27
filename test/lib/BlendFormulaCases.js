/*
 * Enumerate every input to the parts of the blend kernels where rewriting the arithmetic can change the result, and
 * check that two CPBlend modules agree on all of them. Shared by test/CPBlendNew.js (which runs a subset of the
 * transparent-fusion inputs) and test/CPBlendNewLong.js (which runs all of them).
 *
 * Why enumerate: rewriting a formula's floating-point arithmetic as integer arithmetic can differ from the original in
 * rare cases where float rounding lands just below an integer, which sampled tests could miss.
 *
 * - Layer alpha expressions (shared by all blend modes) are checked through replaceAlpha, which stores the effective
 *   layer alpha into the fusion, for every (pixel alpha, mask value, layerAlpha) combination.
 * - Each mode's "onto opaque fusion" formula is checked for every (layer colour, fusion colour, layer alpha)
 *   combination (16.7 million, a fraction of a second).
 * - Each mode's "onto transparent fusion" formula is checked for every (layer colour, fusion colour, fusion alpha)
 *   combination, for each requested layer alpha (all 256 of them gives 4.3 billion inputs, which takes a while).
 *
 * The opaque-layer, unmasked kernel of each mode is used for the formula checks. The other variants of a mode share
 * the formula and differ only in how the effective layer alpha is computed, which is checked separately.
 *
 * Passthrough isn't covered: its formula also depends on the layer/mask mix, so there are too many inputs to
 * enumerate. The sampled tests in test/CPBlendNew.js compare it.
 */

import CPColorBmp from "../../js/engine/CPColorBmp.js";
import CPGreyBmp from "../../js/engine/CPGreyBmp.js";
import CPRect from "../../js/util/CPRect.js";
import {assertSameBytes} from "./BlendFunctionCases.js";

const
	COMBOS_PER_ROW = 65536, // Every (layer colour, fusion colour) pair
	PIXELS_PER_ROW = Math.ceil(COMBOS_PER_ROW / 3), // Each pixel holds three pairs, one per colour channel

	ALL_ALPHAS = Array.from({length: 256}, (_, i) => i);

export {ALL_ALPHAS};

/**
 * The blend modes whose formulas can be checked exhaustively (every mode with opaque/transparent fusion kernels,
 * except passthrough).
 *
 * @param {Object} CPBlendModule
 * @returns {string[]}
 */
export function formulaBlendModes(CPBlendModule) {
	return Object.keys(CPBlendModule)
		.map(name => (name.match(/^(\w+)OntoOpaqueFusionWithOpaqueLayer$/) || [])[1])
		.filter(mode => mode && mode !== "passthrough" && CPBlendModule[mode + "OntoTransparentFusionWithOpaqueLayer"]);
}

/**
 * Check every layer alpha expression, for every (pixel alpha, mask value, layerAlpha) combination.
 */
export function checkLayerAlphaExpressions(CPBlendOld, CPBlendNew) {
	const
		layer = new CPColorBmp(256, 256),
		mask = new CPGreyBmp(256, 256, 8),
		oldFusion = new CPColorBmp(256, 256),
		newFusion = new CPColorBmp(256, 256),
		rect = new CPRect(0, 0, 256, 256),
		transparentLayerAlphas = ALL_ALPHAS.slice(0, 100);

	// Every (pixel alpha, mask value) pair
	for (let y = 0; y < 256; y++) {
		for (let x = 0; x < 256; x++) {
			layer.data[(y * 256 + x) * 4 + 3] = x;
			mask.data[y * 256 + x] = y;
		}
	}

	for (let [name, layerAlphas] of [
		["replaceAlphaOntoFusionWithOpaqueLayer", [100]],
		["replaceAlphaOntoFusionWithOpaqueLayerMasked", [100]],
		["replaceAlphaOntoFusionWithTransparentLayer", transparentLayerAlphas],
		["replaceAlphaOntoFusionWithTransparentLayerMasked", transparentLayerAlphas]
	]) {
		for (let layerAlpha of layerAlphas) {
			oldFusion.data.fill(0);
			newFusion.data.fill(0);
			CPBlendOld[name](oldFusion, layer, layerAlpha, rect, mask);
			CPBlendNew[name](newFusion, layer, layerAlpha, rect, mask);
			assertSameBytes(name, oldFusion.data, newFusion.data,
				i => `pixel alpha ${(i >> 2) & 255}, mask ${i >> 10}, layerAlpha ${layerAlpha}`);
		}
	}
}

/**
 * Bitmaps holding every (layer colour, fusion colour) pair in each row, reused between modes since they're large.
 */
export class BlendFormulaInputs {
	constructor() {
		this.layer = new CPColorBmp(PIXELS_PER_ROW, 256);
		this.pristineFusion = new CPColorBmp(PIXELS_PER_ROW, 256);
		this.oldFusion = new CPColorBmp(PIXELS_PER_ROW, 256);
		this.newFusion = new CPColorBmp(PIXELS_PER_ROW, 256);
		this.rect = new CPRect(0, 0, PIXELS_PER_ROW, 256);

		this._fillColours(this.layer, 0);
		this._fillColours(this.pristineFusion, 1);
	}

	/**
	 * The colour pair [layer colour, fusion colour] held by byte i of a row.
	 */
	static comboOfByte(i) {
		const k = ((i >> 2) * 3 + (i & 3)) % COMBOS_PER_ROW;
		return [k & 255, k >> 8];
	}

	_fillColours(bmp, which) {
		for (let y = 0; y < 256; y++) {
			for (let x = 0; x < PIXELS_PER_ROW; x++) {
				for (let channel = 0; channel < 3; channel++) {
					bmp.data[(y * PIXELS_PER_ROW + x) * 4 + channel] = BlendFormulaInputs.comboOfByte(x * 4 + channel)[which];
				}
			}
		}
	}

	_setAlphas(bmp, alphaOfRow) {
		for (let y = 0; y < 256; y++) {
			const alpha = alphaOfRow(y);
			for (let x = 0; x < PIXELS_PER_ROW; x++) {
				bmp.data[(y * PIXELS_PER_ROW + x) * 4 + 3] = alpha;
			}
		}
	}

	_describeByte(i, alphaText) {
		const pix = i >> 2, x = pix % PIXELS_PER_ROW, y = (pix / PIXELS_PER_ROW) | 0, channel = i & 3;

		if (channel === 3) {
			return `the alpha channel, ${alphaText(y)}`;
		}
		const [c1, c2] = BlendFormulaInputs.comboOfByte(x * 4 + channel);
		return `layer colour ${c1}, fusion colour ${c2}, ${alphaText(y)}`;
	}

	_compareOnce(CPBlendOld, CPBlendNew, name, alphaText) {
		this.oldFusion.data.set(this.pristineFusion.data);
		this.newFusion.data.set(this.pristineFusion.data);
		CPBlendOld[name](this.oldFusion, this.layer, 100, this.rect);
		CPBlendNew[name](this.newFusion, this.layer, 100, this.rect);
		assertSameBytes(name, this.oldFusion.data, this.newFusion.data, i => this._describeByte(i, alphaText));
	}

	/**
	 * Check the mode's "onto opaque fusion" formula for every (layer colour, fusion colour, layer alpha).
	 */
	checkOntoOpaqueFusion(CPBlendOld, CPBlendNew, mode) {
		const name = mode + "OntoOpaqueFusionWithOpaqueLayer";

		checkModeExists(CPBlendOld, CPBlendNew, name);

		// Row y has layer alpha y
		this._setAlphas(this.layer, y => y);
		this._setAlphas(this.pristineFusion, () => 255);
		this._compareOnce(CPBlendOld, CPBlendNew, name, y => `layer alpha ${y}`);
	}

	/**
	 * Check the mode's "onto transparent fusion" formula for every (layer colour, fusion colour, fusion alpha), for
	 * each of the given layer alphas.
	 *
	 * @param {int[]} layerAlphas - pixel alphas of the layer, 0-255
	 */
	checkOntoTransparentFusion(CPBlendOld, CPBlendNew, mode, layerAlphas = ALL_ALPHAS) {
		const name = mode + "OntoTransparentFusionWithOpaqueLayer";

		checkModeExists(CPBlendOld, CPBlendNew, name);

		// Row y has fusion alpha y, one pass per layer alpha
		this._setAlphas(this.pristineFusion, y => y);

		for (let layerAlpha of layerAlphas) {
			this._setAlphas(this.layer, () => layerAlpha);
			this._compareOnce(CPBlendOld, CPBlendNew, name, y => `layer alpha ${layerAlpha}, fusion alpha ${y}`);
		}
	}
}

function checkModeExists(CPBlendOld, CPBlendNew, name) {
	if (!CPBlendOld[name] || !CPBlendNew[name]) {
		throw new Error(`Unknown blend function ${name}`);
	}
}
