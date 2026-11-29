/*
	ChickenPaint

	ChickenPaint is a translation of ChibiPaint from Java to JavaScript
	by Nicholas Sherlock / Chicken Smoothie.

	ChibiPaint is Copyright (c) 2006-2008 Marc Schefer

	ChickenPaint is free software: you can redistribute it and/or modify
	it under the terms of the GNU General Public License as published by
	the Free Software Foundation, either version 3 of the License, or
	(at your option) any later version.

	ChickenPaint is distributed in the hope that it will be useful,
	but WITHOUT ANY WARRANTY; without even the implied warranty of
	MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
	GNU General Public License for more details.

	You should have received a copy of the GNU General Public License
	along with ChickenPaint. If not, see <http://www.gnu.org/licenses/>.
*/

/*
 * The document save path is the most important thing to keep working: if the user hits some other bug, they must
 * still be able to save their drawing. These tests run everything CPResourceSaver.save() relies on (the flat PNG,
 * swatches, and .chi serialization) over a deliberately nasty document, in various in-progress editing states, and
 * check that the .chi round-trips exactly.
 */

import assert from "assert";

import CPArtwork from "../js/engine/CPArtwork.js";
import CPBlend from "../js/engine/CPBlend.js";
import CPBrushInfo from "../js/engine/CPBrushInfo.js";
import CPImageLayer from "../js/engine/CPImageLayer.js";
import CPLayerGroup from "../js/engine/CPLayerGroup.js";
import CPRect from "../js/util/CPRect.js";
import CPTransform from "../js/util/CPTransform.js";
import AdobeColorTable from "../js/util/AdobeColorTable.js";
import {save as chiSave, load as chiLoad} from "../js/engine/CPChibiFile.js";

// Odd sizes to shake out edge handling
const
	WIDTH = 37,
	HEIGHT = 23;

/**
 * Fill the bitmap's data with deterministic pseudo-random bytes.
 *
 * @param {(CPColorBmp|CPGreyBmp)} bitmap
 * @param {int} seed
 */
function fillNoise(bitmap, seed) {
	let
		s = seed;

	for (let i = 0; i < bitmap.data.length; i++) {
		s = (s * 1103515245 + 12345) & 0x7FFFFFFF;
		bitmap.data[i] = (s >> 16) & 0xFF;
	}
}

/**
 * Build an artwork which uses every blend mode, pass-through and regular groups (nested), masks (visible and hidden),
 * clipping groups, hidden layers and odd opacities. An image layer is left active.
 *
 * @returns {CPArtwork}
 */
function buildComplexArtwork() {
	let
		artwork = new CPArtwork(WIDTH, HEIGHT),
		seed = 1;

	artwork.addBackgroundLayer();

	// Every non-group blend mode, as plain layers at the root
	for (let mode = CPBlend.LM_FIRST; mode <= CPBlend.LM_LAST; mode++) {
		if (mode === CPBlend.LM_PASSTHROUGH) {
			continue;
		}

		let
			layer = artwork.addLayer("layer");

		artwork.setActiveLayer(layer, false);
		fillNoise(layer.image, seed++);
		artwork.setLayerBlendMode(mode);
		artwork.setLayerAlpha([100, 37, 0, 73][mode % 4]);

		if (mode % 3 === 0) {
			artwork.addLayerMask();
			fillNoise(layer.mask, seed++);

			if (mode % 2) {
				artwork.setLayerMaskVisible(layer, false);
			}
		}
		if (mode % 5 === 4) {
			artwork.setLayerVisibility(layer, false);
		}
		if (mode % 4 === 1 && artwork.isCreateClippingMaskAllowed()) {
			artwork.createClippingMask();
		}
	}

	// Groups of various blend modes, each containing every blend mode again, plus a nested pass-through group
	for (let groupMode of [CPBlend.LM_PASSTHROUGH, CPBlend.LM_NORMAL, CPBlend.LM_MULTIPLY, CPBlend.LM_SCREEN, CPBlend.LM_OVERLAY]) {
		let
			group = artwork.addLayer("group");

		artwork.setActiveLayer(group, false);
		artwork.setLayerBlendMode(groupMode);
		artwork.setLayerAlpha(groupMode === CPBlend.LM_NORMAL ? 61 : 100);

		if (groupMode === CPBlend.LM_MULTIPLY) {
			artwork.addLayerMask();
			fillNoise(group.mask, seed++);
		}

		for (let mode = CPBlend.LM_FIRST; mode <= CPBlend.LM_LAST; mode++) {
			if (mode === CPBlend.LM_PASSTHROUGH) {
				continue;
			}

			artwork.setActiveLayer(group, false);

			let
				layer = artwork.addLayer("layer");

			assert.strictEqual(layer.parent, group);

			artwork.setActiveLayer(layer, false);
			fillNoise(layer.image, seed++);
			artwork.setLayerBlendMode(mode);
			artwork.setLayerAlpha([100, 51, 13][mode % 3]);

			if (mode % 4 === 2) {
				artwork.addLayerMask();
				fillNoise(layer.mask, seed++);
			}
			if (mode % 3 === 2 && artwork.isCreateClippingMaskAllowed()) {
				artwork.createClippingMask();
			}
		}

		artwork.setActiveLayer(group, false);

		let
			inner = artwork.addLayer("group");

		artwork.setActiveLayer(inner, false);

		let
			innerLayer = artwork.addLayer("layer");

		artwork.setActiveLayer(innerLayer, false);
		fillNoise(innerLayer.image, seed++);
		artwork.setLayerBlendMode(CPBlend.LM_DODGE);
	}

	let
		top = artwork.addLayer("layer");

	artwork.setActiveLayer(top, false);
	fillNoise(top.image, seed++);

	return artwork;
}

/**
 * Make a soft-edged, non-rectangular selection with a hole in it.
 *
 * @param {CPArtwork} artwork
 */
function selectBlob(artwork) {
	artwork.rectangleSelection(new CPRect(3, 2, 20, 15));
	artwork.lassoSelection([{x: 10, y: 1}, {x: 35, y: 10}, {x: 15, y: 22}], CPArtwork.SELECTION_MODE_ADD, 2.5);
	artwork.rectangleSelection(new CPRect(12, 6, 16, 9), CPArtwork.SELECTION_MODE_SUBTRACT);

	assert(artwork.hasSelection() && !artwork.isSelectionRectangular());
}

/**
 * Give the active image layer a mask filled with noise, and start editing it.
 *
 * @param {CPArtwork} artwork
 */
function editNewNoiseMask(artwork) {
	let
		layer = artwork.getActiveLayer();

	artwork.addLayerMask();
	fillNoise(layer.mask, 99);
	artwork.setActiveLayer(layer, true);
}

function softBrush() {
	return new CPBrushInfo({
		size: 9,
		alpha: 200,
		isAA: true,
		minSpacing: 0.5,
		spacing: 0.05,
		pressureSize: false,
		pressureAlpha: false,
		tip: CPBrushInfo.TIP_ROUND_AA,
		brushMode: CPBrushInfo.BRUSH_MODE_PAINT,
		paintMode: CPBrushInfo.PAINT_MODE_OPACITY
	});
}

function layerSummary(artwork) {
	return artwork.getLayersRoot().getLinearizedLayerList(false).map(layer =>
		[
			layer instanceof CPLayerGroup ? "group" : "layer", layer.name, layer.blendMode, layer.alpha, layer.visible,
			!!layer.mask, layer.maskVisible, !!layer.clip
		].join(",")
	).join("\n");
}

/**
 * Check that the artwork can be saved the way CPResourceSaver.save() saves it, and that the .chi file loads back
 * identically.
 *
 * @param {CPArtwork} artwork
 * @param {boolean} [expectLayers=true] - False if the artwork is expected to be saved as a flat PNG only
 * @returns {Promise}
 */
async function assertSavesCorrectly(artwork, expectLayers = true) {
	for (let rotation = 0; rotation < 4; rotation++) {
		let
			png = artwork.getFlatPNG(rotation);

		assert.strictEqual(png.substring(0, 8), "\x89PNG\r\n\x1A\n", "flat PNG has a bad signature");
	}

	let
		swatches = new AdobeColorTable().write([0xFF0000, 0x00FF00, 0x0000FF, 0x123456]);

	assert.strictEqual(swatches.length, 2 * 2 + 4 * 10);

	assert.strictEqual(artwork.isSimpleDrawing(), !expectLayers);

	if (!expectLayers) {
		return;
	}

	let
		// Skip the pauses between layers meant to keep the browser responsive, or these tests would take half a minute
		result = await chiSave(artwork, {yieldBetweenLayers: false}),
		// Node has a global Blob, so CPChibiFile takes its browser branch and gives us one of those
		bytes = result.bytes instanceof Uint8Array ? result.bytes : new Uint8Array(await result.bytes.arrayBuffer()),
		reloaded = await chiLoad(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));

	assert.strictEqual(layerSummary(reloaded), layerSummary(artwork), "layer structure changed over the round-trip");

	let
		original = artwork.getLayersRoot().getLinearizedLayerList(false),
		loaded = reloaded.getLayersRoot().getLinearizedLayerList(false);

	for (let i = 0; i < original.length; i++) {
		if (original[i] instanceof CPImageLayer) {
			assert(Buffer.from(original[i].image.data).equals(Buffer.from(loaded[i].image.data)), "image of " + original[i].name + " changed");
		}
		if (original[i].mask) {
			assert(Buffer.from(original[i].mask.data).equals(Buffer.from(loaded[i].mask.data)), "mask of " + original[i].name + " changed");
		}
	}

	assert.strictEqual(reloaded.getFlatPNG(0), artwork.getFlatPNG(0), "reloaded document flattens differently");
}

describe("CPArtwork saving", function() {
	// These build and save a ~100 layer document many times
	this.timeout(10000);

	let
		addedWindow = false;

	before(function() {
		// getFlatPNG() decodes the PNG data URL with window.atob(), which Node doesn't have
		if (typeof window === "undefined") {
			global.window = {
				atob: s => Buffer.from(s, "base64").toString("binary")
			};
			addedWindow = true;
		}
	});

	after(function() {
		if (addedWindow) {
			delete global.window;
		}
	});

	it("should build a test document which uses all the features it's supposed to", function() {
		let
			layers = buildComplexArtwork().getLayersRoot().getLinearizedLayerList(false);

		assert.strictEqual(new Set(layers.map(layer => layer.blendMode)).size, CPBlend.LM_LAST - CPBlend.LM_FIRST + 1);
		assert(layers.filter(layer => layer instanceof CPLayerGroup).length >= 10);
		assert(layers.some(layer => layer.clip));
		assert(layers.some(layer => layer.mask && layer.maskVisible));
		assert(layers.some(layer => layer.mask && !layer.maskVisible));
		assert(layers.some(layer => !layer.visible));
	});

	it("should save a simple single-layer document as a flat PNG", async function() {
		let
			artwork = new CPArtwork(WIDTH, HEIGHT);

		artwork.addBackgroundLayer();

		await assertSavesCorrectly(artwork, false);
	});

	it("should save and reload a complex document exactly", async function() {
		await assertSavesCorrectly(buildComplexArtwork());
	});

	it("should save with a soft non-rectangular selection active", async function() {
		let
			artwork = buildComplexArtwork();

		selectBlob(artwork);

		await assertSavesCorrectly(artwork);
	});

	it("should save after a magic wand selection of the merged image", async function() {
		let
			artwork = buildComplexArtwork();

		selectBlob(artwork);
		artwork.magicWandSelection(5, 5, CPArtwork.SELECTION_MODE_INTERSECT, {tolerance: 80, contiguous: false, sampleAllLayers: true, feather: 1});

		await assertSavesCorrectly(artwork);
	});

	for (let editMask of [false, true]) {
		it("should save during and after a brush stroke clipped to the selection" + (editMask ? " on a layer mask" : ""), async function() {
			let
				artwork = buildComplexArtwork();

			selectBlob(artwork);

			if (editMask) {
				editNewNoiseMask(artwork);
			}

			artwork.setBrush(softBrush());
			artwork.setForegroundColor(0x336699);
			artwork.beginStroke(2, 2, 1);
			artwork.continueStroke(30, 20, 1);
			artwork.continueStroke(5, 20, 1);

			// Saving mid-stroke merges the stroke buffer
			await assertSavesCorrectly(artwork);

			artwork.endStroke();

			await assertSavesCorrectly(artwork);
		});
	}

	for (let editMask of [false, true]) {
		for (let interpolation of ["smooth", "sharp"]) {
			let
				description = `(${interpolation} interpolation${editMask ? ", on a layer mask" : ""})`;

			/**
			 * @param {CPArtwork} artwork
			 */
			function beginTransform(artwork) {
				selectBlob(artwork);

				if (editMask) {
					editNewNoiseMask(artwork);
				}

				artwork.setTransformInterpolation(interpolation);
				assert(artwork.transformAffineBegin());

				let
					transform = new CPTransform();

				transform.translate(4.5, -3.25);
				transform.rotateAroundPoint(0.4, 18, 11);
				transform.scale(1.3, 0.8);

				artwork.transformAffineAmend(transform);
			}

			it("should save during, after and upon undo of an affine transform of a selection " + description, async function() {
				let
					artwork = buildComplexArtwork();

				beginTransform(artwork);
				await assertSavesCorrectly(artwork);

				artwork.transformAffineFinish();
				await assertSavesCorrectly(artwork);

				artwork.undo();
				await assertSavesCorrectly(artwork);
			});

			it("should save after aborting an affine transform of a selection " + description, async function() {
				let
					artwork = buildComplexArtwork();

				beginTransform(artwork);
				artwork.transformAffineAbort();

				await assertSavesCorrectly(artwork);
			});
		}
	}

	it("should save after many selection-clipped operations, and after undoing and redoing them", async function() {
		const
			NUM_OPERATIONS = 11;

		let
			artwork = buildComplexArtwork();

		selectBlob(artwork);

		artwork.move(5, -2, false);
		artwork.move(-9, 4, true);
		artwork.hFlip();
		artwork.vFlip();
		artwork.floodFill(1, 1);
		artwork.fill(0xFF00FF00);
		artwork.invert();
		artwork.boxBlur(2, 3, 2);
		artwork.monochromaticNoise();
		artwork.colorNoise();
		artwork.cutSelection();

		await assertSavesCorrectly(artwork);

		for (let i = 0; i < NUM_OPERATIONS; i++) {
			artwork.undo();
		}
		await assertSavesCorrectly(artwork);

		for (let i = 0; i < NUM_OPERATIONS; i++) {
			artwork.redo();
		}
		await assertSavesCorrectly(artwork);
	});
});
