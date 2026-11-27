/*
 * Helpers for exercising every generated blend function (CPBlend.js / CPBlendNew.js) with inputs that respect its
 * preconditions. Shared by test/CPBlendNew.js, test/blending/new/benchmark.js and
 * test/blending/new/inspect-kernels.js.
 *
 * No bare module imports, so this also loads in a browser (with an import map for js/util/Canvas.js).
 */

import CPColorBmp from "../../js/engine/CPColorBmp.js";
import CPGreyBmp from "../../js/engine/CPGreyBmp.js";
import CPRect from "../../js/util/CPRect.js";

export const
	/**
	 * Channel values which are most likely to reveal rounding or overflow differences.
	 */
	EDGE_CASE_VALUES = [0, 1, 2, 127, 128, 129, 253, 254, 255],

	ALL_TRANSPARENT_LAYER_ALPHAS = Array.from({length: 100}, (_, i) => i);

/**
 * List the generated blend functions of a CPBlend module (ignoring anything added to it by CPBlendAdditional.js).
 *
 * @param {Object} CPBlendModule - the generated module's default export
 * @returns {string[]}
 */
export function generatedBlendFunctionNames(CPBlendModule) {
	return Object.keys(CPBlendModule)
		// Only the names BlendGenerator.js emits. CPBlendAdditional.js adds hand-written helpers like fuseImageOntoImage
		// and normalFuseImageOntoImageAtPosition to CPBlend, which must not match.
		.filter(name => typeof CPBlendModule[name] === "function"
			&& /Onto(Opaque|Transparent)?FusionWith|^upgradeMultiplyOf|^_\w+AtPosition$/.test(name))
		.sort();
}

/**
 * Describe the call signature and input preconditions of a generated blend function, based on the naming convention
 * used by BlendGenerator.js.
 *
 * @param {string} name
 * @returns {{name: string, signature: ("standard"|"masked"|"atPosition"), opaqueFusion: boolean,
 *            opaqueLayer: boolean, writesLayer: boolean}}
 */
export function describeBlendFunction(name) {
	return {
		name,
		signature: name.endsWith("AtPosition") ? "atPosition" : name.endsWith("Masked") ? "masked" : "standard",
		// "...OntoOpaqueFusion..." and the multiply upgrade functions require every fusion pixel to be opaque
		opaqueFusion: /OntoOpaqueFusion/.test(name) || name.startsWith("upgradeMultiply"),
		// "Opaque layer" means the layerAlpha parameter must be 100, otherwise it must be less than 100
		opaqueLayer: /(With|Of)OpaqueLayer/.test(name) || name.endsWith("AtPosition"),
		// The multiply upgrade functions write their result back into the layer
		writesLayer: name.startsWith("upgradeMultiply")
	};
}

export function mulberry32(seed) {
	return function() {
		seed = (seed + 0x6D2B79F5) | 0;
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/**
 * Fill a fusion/layer pair so that the first pixels cover every combination of edge-case fusion colour, fusion
 * alpha, layer colour and layer alpha, and the rest are random.
 *
 * @param {CPColorBmp} fusion
 * @param {CPColorBmp} layer
 * @param {boolean} opaqueFusion - Force every fusion pixel's alpha to 255
 * @param {int} seed
 */
export function fillEdgeCasePair(fusion, layer, opaqueFusion, seed) {
	const
		random = mulberry32(seed),
		fusionAlphas = opaqueFusion ? [255] : EDGE_CASE_VALUES;

	let pixIndex = 0;

	outer:
	for (let fusionColor of EDGE_CASE_VALUES) {
		for (let fusionAlpha of fusionAlphas) {
			for (let layerColor of EDGE_CASE_VALUES) {
				for (let layerAlpha of EDGE_CASE_VALUES) {
					if (pixIndex >= fusion.data.length) {
						break outer;
					}
					// Vary the channels a little so a channel-mixup bug can't hide
					fusion.data[pixIndex] = fusionColor;
					fusion.data[pixIndex + 1] = 255 - fusionColor;
					fusion.data[pixIndex + 2] = fusionColor;
					fusion.data[pixIndex + 3] = fusionAlpha;

					layer.data[pixIndex] = layerColor;
					layer.data[pixIndex + 1] = layerColor;
					layer.data[pixIndex + 2] = 255 - layerColor;
					layer.data[pixIndex + 3] = layerAlpha;

					pixIndex += 4;
				}
			}
		}
	}

	for (; pixIndex < fusion.data.length; pixIndex++) {
		fusion.data[pixIndex] = opaqueFusion && pixIndex % 4 === 3 ? 255 : random() * 256;
		layer.data[pixIndex] = random() * 256;
	}
}

/**
 * Fill a mask with every edge-case value followed by random values.
 *
 * @param {CPGreyBmp} mask
 * @param {int} seed
 */
export function fillEdgeCaseMask(mask, seed) {
	const random = mulberry32(seed);

	for (let i = 0; i < mask.data.length; i++) {
		mask.data[i] = i < EDGE_CASE_VALUES.length * 4 ? EDGE_CASE_VALUES[i % EDGE_CASE_VALUES.length] : random() * 256;
	}
}

/**
 * Fill a fusion/layer/mask with a realistic "painting": the layer is runs of fully transparent, fully opaque and
 * antialiased pixels (so alpha branches are mostly predictable), and the mask is solid except at feathered edges.
 */
export function fillPainting(fusion, layer, mask, opaqueFusion, seed) {
	const random = mulberry32(seed);

	for (let i = 0; i < fusion.data.length; i++) {
		fusion.data[i] = opaqueFusion && i % 4 === 3 ? 255 : random() * 256;
	}

	let runLeft = 0, runKind = 0;

	for (let pix = 0; pix < layer.width * layer.height; pix++) {
		if (runLeft-- <= 0) {
			const r = random();
			runKind = r < 0.45 ? 0 : r < 0.9 ? 1 : 2;
			runLeft = runKind === 2 ? 1 + random() * 4 : 20 + random() * 300;
		}
		layer.data[pix * 4] = random() * 256;
		layer.data[pix * 4 + 1] = random() * 256;
		layer.data[pix * 4 + 2] = random() * 256;
		layer.data[pix * 4 + 3] = runKind === 0 ? 0 : runKind === 1 ? 255 : 1 + random() * 254;
		mask.data[pix] = runKind === 2 ? random() * 256 : 255;
	}
}

/**
 * Inputs for calling one blend function: freshly-filled bitmaps that can be reset between calls.
 */
export class BlendFunctionInputs {
	/**
	 * @param {Object} description - from describeBlendFunction()
	 * @param {int} width
	 * @param {int} height
	 */
	constructor(description, width, height) {
		this.description = description;
		this.layer = new CPColorBmp(width, height);
		this.mask = new CPGreyBmp(width, height, 8);

		if (description.signature === "atPosition") {
			// The fusion is a different size to the layer, and we blend at an offset into it
			this.fusion = new CPColorBmp(width + 37, height + 21);
			this.destX = 29;
			this.destY = 13;
		} else {
			this.fusion = new CPColorBmp(width, height);
		}

		this.pristineFusion = null;
		this.pristineLayer = null;
	}

	/**
	 * @param {("edgeCases"|"noise"|"painting")} dataset
	 * @param {int} seed
	 */
	fill(dataset, seed) {
		const {fusion, layer, mask, description} = this;

		if (fusion.width !== layer.width) {
			// atPosition: fill a same-size scratch pair, then place it into the larger fusion
			const scratch = new BlendFunctionInputs({...description, signature: "standard"}, layer.width, layer.height);

			scratch.fill(dataset, seed);
			layer.data.set(scratch.layer.data);
			mask.data.set(scratch.mask.data);

			const random = mulberry32(seed + 1);
			for (let i = 0; i < fusion.data.length; i++) {
				fusion.data[i] = description.opaqueFusion && i % 4 === 3 ? 255 : random() * 256;
			}
		} else if (dataset === "painting") {
			fillPainting(fusion, layer, mask, description.opaqueFusion, seed);
		} else if (dataset === "noise") {
			const random = mulberry32(seed);
			for (let i = 0; i < fusion.data.length; i++) {
				fusion.data[i] = description.opaqueFusion && i % 4 === 3 ? 255 : random() * 256;
				layer.data[i] = random() * 256;
			}
			for (let i = 0; i < mask.data.length; i++) {
				mask.data[i] = random() * 256;
			}
		} else {
			fillEdgeCasePair(fusion, layer, description.opaqueFusion, seed);
			fillEdgeCaseMask(mask, seed + 1);
		}

		this.pristineFusion = fusion.data.slice();
		this.pristineLayer = layer.data.slice();
		return this;
	}

	/**
	 * Restore the fusion and layer to how fill() left them (the mask is never modified).
	 */
	reset() {
		this.fusion.data.set(this.pristineFusion);
		this.layer.data.set(this.pristineLayer);
	}

	/**
	 * The rects to blend: the whole layer, and an inset one that exercises the row stride handling.
	 *
	 * @returns {CPRect[]}
	 */
	rects() {
		const {width, height} = this.layer;
		return [new CPRect(0, 0, width, height), new CPRect(3, 5, width - 7, height - 2)];
	}

	/**
	 * Call the given blend function with these inputs.
	 *
	 * @param {function} blendFunction
	 * @param {int} layerAlpha
	 * @param {CPRect} rect
	 */
	call(blendFunction, layerAlpha, rect) {
		switch (this.description.signature) {
			case "masked":
				return blendFunction(this.fusion, this.layer, layerAlpha, rect, this.mask);
			case "atPosition":
				return blendFunction(this.fusion, this.layer, layerAlpha, rect, this.destX, this.destY);
			default:
				return blendFunction(this.fusion, this.layer, layerAlpha, rect);
		}
	}

	/**
	 * The layer alphas the function may legally be called with.
	 *
	 * @returns {int[]}
	 */
	legalLayerAlphas() {
		return this.description.opaqueLayer ? [100] : ALL_TRANSPARENT_LAYER_ALPHAS;
	}
}

/**
 * Throw if two arrays of output bytes differ, describing the first difference.
 *
 * @param {string} label - prefix for the error message
 * @param {Uint8ClampedArray} expected - CPBlend's output
 * @param {Uint8ClampedArray} actual - CPBlendNew's output
 * @param {function(int):string} describeByte - describes the inputs that produced the byte at the given index
 */
export function assertSameBytes(label, expected, actual, describeByte = i => `byte ${i} (pixel ${i >> 2}, channel ${i & 3})`) {
	if (expected.length !== actual.length) {
		throw new Error(`${label}: output lengths differ, CPBlend=${expected.length} CPBlendNew=${actual.length}`);
	}
	for (let i = 0; i < expected.length; i++) {
		if (expected[i] !== actual[i]) {
			throw new Error(`${label}: CPBlend=${expected[i]} CPBlendNew=${actual[i]} for ${describeByte(i)}`);
		}
	}
}
