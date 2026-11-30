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

import assert from "assert";

import CPArtwork from "../js/engine/CPArtwork.js";
import CPBrushInfo from "../js/engine/CPBrushInfo.js";
import CPColorBmp from "../js/engine/CPColorBmp.js";
import CPRect from "../js/util/CPRect.js";
import CPTransform from "../js/util/CPTransform.js";
import TestUtil from "./lib/TestUtil.js";

/**
 * Select an L-shaped (non-rectangular) region:
 *
 * OO..
 * O...
 * ....
 * ....
 *
 * @this {CPArtwork}
 */
function selectLShape() {
	this.rectangleSelection(new CPRect(0, 0, 2, 1));
	this.rectangleSelection(new CPRect(0, 1, 1, 2), CPArtwork.SELECTION_MODE_ADD);
	assert(this.hasSelection() && !this.isSelectionRectangular());
}

function selectionAsString(artwork) {
	let
		result = "";

	for (let y = 0; y < artwork.height; y++) {
		for (let x = 0; x < artwork.width; x++) {
			let
				value = artwork.getSelectionValue(x, y);

			result += value === 255 ? "O" : value === 0 ? "." : "~";
		}
		result += "\n";
	}

	return result;
}

function stripIndent(text) {
	return text.split("\n").map(line => line.trim()).filter(line => line.length).join("\n") + "\n";
}

/**
 * A big square brush that covers the whole of a small test image in one dab at full opacity.
 */
function bigBrush(brushMode = CPBrushInfo.BRUSH_MODE_PAINT, alpha = 255) {
	return new CPBrushInfo({
		size: 32,
		alpha: alpha,
		isAA: false,
		minSpacing: 0.5,
		spacing: 0.05,
		pressureSize: false,
		pressureAlpha: false,
		tip: CPBrushInfo.TIP_SQUARE_PIXEL,
		brushMode: brushMode,
		paintMode: CPBrushInfo.PAINT_MODE_OPACITY
	});
}

/**
 * @this {CPArtwork}
 */
function paintOneDab(brush, color) {
	this.setBrush(brush);
	this.setForegroundColor(color);

	assert(this.beginStroke(2, 2, 1.0));
	this.endStroke();
}

/**
 * Check that the clip contains red in the L-shaped selection, and is transparent elsewhere.
 *
 * @param {CPColorBmp} bmp
 */
function assertClipIsLShape(bmp) {
	assert.strictEqual(bmp.width, 2);
	assert.strictEqual(bmp.height, 2);

	assert.strictEqual(bmp.getPixel(0, 0) >>> 0, 0xFFFF0000);
	assert.strictEqual(bmp.getPixel(1, 0) >>> 0, 0xFFFF0000);
	assert.strictEqual(bmp.getPixel(0, 1) >>> 0, 0xFFFF0000);
	assert.strictEqual(bmp.getPixel(1, 1) >>> 24, 0);
}

describe("CPArtwork", function() {
	describe("painting with a selection", function() {
		const
			beforeImage = `
				....
				....
				....
				....
			`,
			beforeMask = `
				OOOO
				OOOO
				OOOO
				OOOO
			`;

		it("should clip brush strokes to a rectangular selection", function() {
			TestUtil.testLayerPaintOperation({
				beforeImage, beforeMask,
				pre: function() {
					this.rectangleSelection(new CPRect(1, 1, 3, 3));
				},
				operation: function() {
					paintOneDab.call(this, bigBrush(), 0xFF0000);
				},
				expectImage: `
					....
					.RR.
					.RR.
					....
				`,
				select: "image",
				expectImageToChange: true,
				testCompact: true
			});
		});

		it("should clip brush strokes to a non-rectangular selection", function() {
			TestUtil.testLayerPaintOperation({
				beforeImage, beforeMask,
				pre: selectLShape,
				operation: function() {
					paintOneDab.call(this, bigBrush(), 0xFF0000);
				},
				expectImage: `
					RR..
					R...
					....
					....
				`,
				select: "image",
				expectImageToChange: true,
				testCompact: true
			});
		});

		it("should clip erasing to the selection", function() {
			let
				artwork = new CPArtwork(4, 4);

			artwork.addLayer("layer");

			let
				layer = artwork.getActiveLayer(),
				before = TestUtil.colorBitmapFromString(`
					RRRR
					RRRR
					RRRR
					RRRR
				`);

			layer.image.copyPixelsFrom(before);

			selectLShape.call(artwork);
			paintOneDab.call(artwork, bigBrush(CPBrushInfo.BRUSH_MODE_ERASE), 0);

			for (let y = 0; y < 4; y++) {
				for (let x = 0; x < 4; x++) {
					assert.strictEqual(layer.image.getPixel(x, y) >>> 24, artwork.getSelectionValue(x, y) === 255 ? 0 : 255);
				}
			}

			artwork.undo();
			assert(layer.image.equals(before));

			artwork.redo();
			assert.strictEqual(layer.image.getPixel(0, 0) >>> 24, 0);
			assert.strictEqual(layer.image.getPixel(3, 3) >>> 24, 255);
		});

		it("should clip smudging to the selection", function() {
			let
				artwork = new CPArtwork(4, 4);

			artwork.addLayer("layer");

			let
				layer = artwork.getActiveLayer();

			layer.image.copyPixelsFrom(TestUtil.colorBitmapFromString(`
				RRRR
				RRRR
				GGGG
				GGGG
			`));

			let
				before = layer.image.clone();

			selectLShape.call(artwork);

			artwork.setBrush(bigBrush(CPBrushInfo.BRUSH_MODE_SMUDGE));
			assert(artwork.beginStroke(2, 4, 1.0));
			artwork.continueStroke(2, 0, 1.0);
			artwork.endStroke();

			for (let y = 0; y < 4; y++) {
				for (let x = 0; x < 4; x++) {
					if (artwork.getSelectionValue(x, y) === 0) {
						assert.strictEqual(layer.image.getPixel(x, y), before.getPixel(x, y), "Pixel " + x + "," + y + " outside selection was modified");
					}
				}
			}

			assert(!layer.image.equals(before), "Smudge should have changed the selected pixels");

			artwork.undo();
			assert(layer.image.equals(before));
		});

		it("should clip painting on layer masks to the selection", function() {
			TestUtil.testLayerPaintOperation({
				beforeImage, beforeMask,
				pre: selectLShape,
				operation: function() {
					// Painting black on the mask
					paintOneDab.call(this, bigBrush(), 0x000000);
				},
				expectMask: `
					..OO
					.OOO
					OOOO
					OOOO
				`,
				select: "mask",
				expectMaskToChange: true,
				testCompact: true
			});
		});

		it("should never modify unselected pixels with any brush mode, and undo should restore the layer", function() {
			const
				BRUSH_MODES = [
					CPBrushInfo.BRUSH_MODE_PAINT, CPBrushInfo.BRUSH_MODE_ERASE, CPBrushInfo.BRUSH_MODE_DODGE,
					CPBrushInfo.BRUSH_MODE_BURN, CPBrushInfo.BRUSH_MODE_WATER, CPBrushInfo.BRUSH_MODE_BLUR,
					CPBrushInfo.BRUSH_MODE_SMUDGE, CPBrushInfo.BRUSH_MODE_OIL
				];

			for (let editMask of [false, true]) {
				for (let brushMode of BRUSH_MODES) {
					let
						artwork = new CPArtwork(32, 32);

					artwork.addLayer("layer");
					artwork.addLayerMask();

					let
						layer = artwork.getActiveLayer();

					// Fill with a pattern so that blur/smudge etc have something to work with
					for (let y = 0; y < 32; y++) {
						for (let x = 0; x < 32; x++) {
							layer.image.data.set([x * 8, y * 8, (x * y) & 0xFF, 128 + x * 4], layer.image.offsetOfPixel(x, y));
							layer.mask.data[layer.mask.offsetOfPixel(x, y)] = (x * 8) ^ (y * 8);
						}
					}

					artwork.setActiveLayer(layer, editMask);

					let
						imageBefore = layer.image.clone(),
						maskBefore = layer.mask.clone();

					// A soft-edged non-rectangular selection
					artwork.lassoSelection([{x: 4, y: 4}, {x: 28, y: 6}, {x: 16, y: 28}], CPArtwork.SELECTION_MODE_REPLACE, 2);

					let
						brush = bigBrush(brushMode, 200);

					brush.size = 20;
					brush.tip = CPBrushInfo.TIP_ROUND_AA;
					artwork.setBrush(brush);
					artwork.setForegroundColor(0x00FF00);

					assert(artwork.beginStroke(0, 16, 1.0));
					artwork.continueStroke(32, 16, 1.0);
					artwork.continueStroke(16, 0, 1.0);
					artwork.continueStroke(16, 32, 1.0);
					artwork.endStroke();

					let
						target = editMask ? layer.mask : layer.image,
						before = editMask ? maskBefore : imageBefore,
						changedSelected = false;

					for (let y = 0; y < 32; y++) {
						for (let x = 0; x < 32; x++) {
							let
								same = target.getPixel(x, y) === before.getPixel(x, y);

							if (artwork.getSelectionValue(x, y) === 0) {
								assert(same, "Brush mode " + brushMode + (editMask ? " (mask)" : "") + " changed unselected pixel " + x + "," + y);
							} else if (!same) {
								changedSelected = true;
							}
						}
					}

					assert(changedSelected, "Brush mode " + brushMode + (editMask ? " (mask)" : "") + " should have painted something");

					// The other half of the layer shouldn't be affected at all
					assert(editMask ? layer.image.equals(imageBefore) : layer.mask.equals(maskBefore));

					artwork.undo();

					assert(layer.image.equals(imageBefore), "Undo of brush mode " + brushMode + " should restore image");
					assert(layer.mask.equals(maskBefore), "Undo of brush mode " + brushMode + " should restore mask");
				}
			}
		});

		it("should partially apply paint in partially-selected areas, without building up", function() {
			let
				artwork = new CPArtwork(40, 40),
				brush = bigBrush();

			artwork.addLayer("layer");

			let
				layer = artwork.getActiveLayer();

			artwork.rectangleSelection(new CPRect(10, 10, 30, 30), CPArtwork.SELECTION_MODE_REPLACE, 4);

			let
				// Find a partially-selected pixel to examine
				edgeX = 10, edgeY = 20,
				selValue = artwork.getSelectionValue(edgeX, edgeY);

			assert(selValue > 0 && selValue < 255);

			brush.size = 80;
			artwork.setBrush(brush);
			artwork.setForegroundColor(0xFF0000);

			// Lots of dabs over the same spot shouldn't increase the opacity beyond the selection value
			assert(artwork.beginStroke(20, 20, 1.0));
			for (let i = 0; i < 10; i++) {
				artwork.continueStroke(20 + (i % 2) * 5, 20, 1.0);
			}
			artwork.endStroke();

			let
				pixel = layer.image.getPixel(edgeX, edgeY);

			assert.strictEqual(pixel & 0xFFFFFF, 0xFF0000, "Partially selected pixel should be pure red");
			assert(Math.abs((pixel >>> 24) - selValue) <= 1, "Alpha " + (pixel >>> 24) + " should match selection " + selValue);

			// Fully selected pixel gets full paint, unselected gets none
			assert.strictEqual(layer.image.getPixel(20, 20) >>> 0, 0xFFFF0000);
			assert.strictEqual(layer.image.getPixel(0, 0) >>> 24, 0);
		});
	});

	describe("effects with a selection", function() {
		const
			beforeImage = `
				OOOO
				OOOO
				OOOO
				OOOO
			`,
			beforeMask = `
				OOOO
				OOOO
				OOOO
				OOOO
			`;

		it("should only fill the selected area", function() {
			TestUtil.testLayerPaintOperation({
				beforeImage, beforeMask,
				pre: selectLShape,
				operation: function() {
					this.fill(0xFFFF0000);
				},
				expectImage: `
					RROO
					ROOO
					OOOO
					OOOO
				`,
				select: "image",
				expectImageToChange: true,
				testCompact: true
			});
		});

		it("should only invert the selected area", function() {
			TestUtil.testLayerPaintOperation({
				beforeImage, beforeMask,
				pre: selectLShape,
				operation: function() {
					this.invert();
				},
				expectImage: `
					XXOO
					XOOO
					OOOO
					OOOO
				`,
				select: "image",
				expectImageToChange: true
			});
		});

		it("should only clear the selected area of the mask", function() {
			TestUtil.testLayerPaintOperation({
				beforeImage, beforeMask,
				pre: selectLShape,
				operation: function() {
					this.clear();
				},
				expectMask: `
					..OO
					.OOO
					OOOO
					OOOO
				`,
				select: "mask",
				expectMaskToChange: true
			});
		});

		/**
		 * Select two separate columns which are only connected to each other through unselected pixels:
		 *
		 * O.O.
		 * O.O.
		 * O.O.
		 * O.O.
		 *
		 * @this {CPArtwork}
		 */
		function selectTwoColumns() {
			this.rectangleSelection(new CPRect(0, 0, 1, 4));
			this.rectangleSelection(new CPRect(2, 0, 3, 4), CPArtwork.SELECTION_MODE_ADD);
			assert(this.hasSelection() && !this.isSelectionRectangular());
		}

		const
			emptyImage = `
				....
				....
				....
				....
			`;

		it("should clip flood fills to a rectangular selection", function() {
			TestUtil.testLayerPaintOperation({
				beforeImage: emptyImage,
				beforeMask,
				pre: function() {
					this.rectangleSelection(new CPRect(0, 0, 2, 2));
					this.setForegroundColor(0xFF0000);
				},
				operation: function() {
					this.floodFill(0, 0);
				},
				expectImage: `
					RR..
					RR..
					....
					....
				`,
				select: "image",
				expectImageToChange: true
			});
		});

		it("should clip flood fills to a non-rectangular selection", function() {
			TestUtil.testLayerPaintOperation({
				beforeImage: emptyImage,
				beforeMask,
				pre: function() {
					selectLShape.call(this);
					this.setForegroundColor(0xFF0000);
				},
				operation: function() {
					this.floodFill(0, 0);
				},
				expectImage: `
					RR..
					R...
					....
					....
				`,
				select: "image",
				expectImageToChange: true,
				testCompact: true
			});
		});

		it("should not let flood fills travel through unselected pixels to reach other parts of the selection", function() {
			TestUtil.testLayerPaintOperation({
				beforeImage: emptyImage,
				beforeMask,
				pre: function() {
					selectTwoColumns.call(this);
					this.setForegroundColor(0xFF0000);
				},
				operation: function() {
					this.floodFill(0, 0);
				},
				expectImage: `
					R...
					R...
					R...
					R...
				`,
				select: "image",
				expectImageToChange: true
			});
		});

		it("should let flood fills travel through selected pixels", function() {
			TestUtil.testLayerPaintOperation({
				beforeImage: `
					..X.
					....
					....
					....
				`,
				beforeMask,
				pre: function() {
					selectTwoColumns.call(this);
					this.rectangleSelection(new CPRect(0, 3, 3, 4), CPArtwork.SELECTION_MODE_ADD);
					this.setForegroundColor(0xFF0000);
				},
				operation: function() {
					this.floodFill(0, 0);
				},
				expectImage: `
					R.X.
					R.R.
					R.R.
					RRR.
				`,
				select: "image",
				expectImageToChange: true
			});
		});

		it("should not let mask flood fills travel through unselected pixels", function() {
			TestUtil.testLayerPaintOperation({
				beforeImage,
				beforeMask,
				pre: function() {
					selectTwoColumns.call(this);
					this.setForegroundColor(0x000000);
				},
				operation: function() {
					this.floodFill(0, 0);
				},
				expectMask: `
					.OOO
					.OOO
					.OOO
					.OOO
				`,
				select: "mask",
				expectMaskToChange: true
			});
		});

		it("should do nothing when flood filling from an unselected pixel", function() {
			for (let select of ["image", "mask"]) {
				TestUtil.testLayerPaintOperation({
					beforeImage: emptyImage,
					beforeMask,
					pre: function() {
						selectLShape.call(this);
						this.setForegroundColor(0xFF0000);
					},
					operation: function() {
						this.floodFill(3, 3);
					},
					select,
					expectImageToChange: false,
					expectMaskToChange: false
				});
			}
		});
	});

	describe("selection tools", function() {
		it("should undo and redo selection changes", function() {
			let
				artwork = new CPArtwork(4, 4),
				states = [];

			artwork.addLayer("layer");
			artwork.clearHistory();

			states.push(selectionAsString(artwork));

			artwork.rectangleSelection(new CPRect(0, 0, 2, 2));
			states.push(selectionAsString(artwork));

			artwork.rectangleSelection(new CPRect(2, 2, 4, 4), CPArtwork.SELECTION_MODE_ADD);
			states.push(selectionAsString(artwork));

			artwork.rectangleSelection(new CPRect(0, 0, 1, 4), CPArtwork.SELECTION_MODE_SUBTRACT);
			states.push(selectionAsString(artwork));

			assert.strictEqual(states[3], stripIndent(`
				.O..
				.O..
				..OO
				..OO
			`));

			artwork.invertSelection();
			states.push(selectionAsString(artwork));

			assert.strictEqual(states[4], stripIndent(`
				O.OO
				O.OO
				OO..
				OO..
			`));

			artwork.selectAll();
			states.push(selectionAsString(artwork));

			// Inverting everything leaves nothing selected
			artwork.invertSelection();
			states.push(selectionAsString(artwork));
			assert(!artwork.hasSelection());

			artwork.rectangleSelection(new CPRect(1, 1, 3, 3));
			states.push(selectionAsString(artwork));

			artwork.deselectAll();
			states.push(selectionAsString(artwork));
			assert(!artwork.hasSelection());

			for (let i = states.length - 2; i >= 0; i--) {
				artwork.undo();
				assert.strictEqual(selectionAsString(artwork), states[i]);
			}
			assert(!artwork.isUndoAllowed());

			for (let i = 1; i < states.length; i++) {
				artwork.redo();
				assert.strictEqual(selectionAsString(artwork), states[i]);
			}
		});

		it("should not create undo entries for selection changes that change nothing", function() {
			let
				artwork = new CPArtwork(4, 4);

			artwork.addLayer("layer");
			artwork.clearHistory();

			artwork.deselectAll();
			artwork.rectangleSelection(new CPRect(1, 1, 2, 2), CPArtwork.SELECTION_MODE_SUBTRACT);
			artwork.invertSelection();

			assert(!artwork.isUndoAllowed());
		});

		it("should select with the lasso", function() {
			let
				artwork = new CPArtwork(4, 4);

			artwork.addLayer("layer");

			artwork.lassoSelection([{x: 0, y: 0}, {x: 2, y: 0}, {x: 2, y: 1}, {x: 1, y: 1}, {x: 1, y: 2}, {x: 0, y: 2}]);

			assert.strictEqual(selectionAsString(artwork), stripIndent(`
				OO..
				O...
				....
				....
			`));

			artwork.lassoSelection([{x: 3, y: 3}, {x: 4, y: 3}, {x: 4, y: 4}, {x: 3, y: 4}], CPArtwork.SELECTION_MODE_ADD);

			assert.strictEqual(selectionAsString(artwork), stripIndent(`
				OO..
				O...
				....
				...O
			`));

			// A click without drawing a shape deselects
			artwork.lassoSelection([{x: 1, y: 1}]);
			assert(!artwork.hasSelection());

			artwork.undo();
			assert.strictEqual(selectionAsString(artwork), stripIndent(`
				OO..
				O...
				....
				...O
			`));
		});

		it("should select similar colors with the magic wand", function() {
			let
				artwork = new CPArtwork(4, 4);

			artwork.addLayer("layer");

			artwork.getActiveLayer().image.copyPixelsFrom(TestUtil.colorBitmapFromString(`
				RRGG
				RGGR
				GGRR
				GGRR
			`));

			artwork.magicWandSelection(0, 0, CPArtwork.SELECTION_MODE_REPLACE, {tolerance: 0, contiguous: true});

			assert.strictEqual(selectionAsString(artwork), stripIndent(`
				OO..
				O...
				....
				....
			`));

			artwork.magicWandSelection(3, 3, CPArtwork.SELECTION_MODE_ADD, {tolerance: 0, contiguous: true});

			assert.strictEqual(selectionAsString(artwork), stripIndent(`
				OO..
				O..O
				..OO
				..OO
			`));

			artwork.magicWandSelection(2, 0, CPArtwork.SELECTION_MODE_REPLACE, {tolerance: 0, contiguous: false});

			assert.strictEqual(selectionAsString(artwork), stripIndent(`
				..OO
				.OO.
				OO..
				OO..
			`));

			// All the green pixels are connected, so subtracting them leaves nothing selected
			artwork.magicWandSelection(0, 3, CPArtwork.SELECTION_MODE_SUBTRACT, {tolerance: 0, contiguous: true});

			assert(!artwork.hasSelection());

			artwork.undo();

			assert.strictEqual(selectionAsString(artwork), stripIndent(`
				..OO
				.OO.
				OO..
				OO..
			`));
		});

		it("should antialias the magic wand selection when asked", function() {
			let
				artwork = new CPArtwork(4, 1);

			artwork.addLayer("layer");
			artwork.addLayerMask();

			let
				layer = artwork.getActiveLayer();

			layer.mask.data.set([100, 150, 150, 100]);
			artwork.setActiveLayer(layer, true);

			artwork.magicWandSelection(0, 0, CPArtwork.SELECTION_MODE_REPLACE, {tolerance: 0, contiguous: true, antialias: true});

			assert.deepStrictEqual([0, 1, 2, 3].map(x => artwork.getSelectionValue(x, 0)), [255, 205, 0, 0]);

			artwork.magicWandSelection(0, 0, CPArtwork.SELECTION_MODE_REPLACE, {tolerance: 0, contiguous: true});

			assert.strictEqual(selectionAsString(artwork), "O...\n");
		});

		it("should sample the layer mask with the magic wand when editing the mask", function() {
			let
				artwork = new CPArtwork(3, 1);

			artwork.addLayer("layer");
			artwork.addLayerMask();

			let
				layer = artwork.getActiveLayer();

			layer.mask.copyPixelsFrom(TestUtil.greyBitmapFromString(`O.O`));
			artwork.setActiveLayer(layer, true);

			artwork.magicWandSelection(0, 0, CPArtwork.SELECTION_MODE_REPLACE, {tolerance: 0, contiguous: false});

			assert.strictEqual(selectionAsString(artwork), "O.O\n");
		});
	});

	describe("clipboard with a selection", function() {
		it("should only copy the selected pixels", function() {
			let
				artwork = new CPArtwork(4, 4);

			artwork.addLayer("layer");
			artwork.getActiveLayer().image.copyPixelsFrom(TestUtil.colorBitmapFromString(`
				RRRR
				RRRR
				RRRR
				RRRR
			`));

			selectLShape.call(artwork);
			artwork.copySelection();

			let
				clip = artwork.getClipboard();

			assert.strictEqual(clip.x, 0);
			assert.strictEqual(clip.y, 0);
			assertClipIsLShape(clip.bmp);
		});

		it("should cut only the selected pixels and restore the selection upon undo", function() {
			TestUtil.testLayerPaintOperation({
				beforeImage: `
					RRRR
					RRRR
					RRRR
					RRRR
				`,
				beforeMask: `
					OOOO
					OOOO
					OOOO
					OOOO
				`,
				pre: selectLShape,
				operation: function() {
					this.cutSelection();
				},
				expectImage: `
					..RR
					.RRR
					RRRR
					RRRR
				`,
				post: function() {
					assert(!this.hasSelection());
					assertClipIsLShape(this.getClipboard().bmp);
				},
				select: "image",
				expectImageToChange: true
			});
		});
	});

	describe("transforming a selection", function() {
		const
			beforeImage = `
				RRGG
				RGGG
				GGGG
				GGGG
			`,
			beforeMask = `
				OOOO
				OOOO
				OOOO
				OOOO
			`,
			expectSelection = stripIndent(`
				....
				....
				..OO
				..O.
			`);

		it("should only move the selected pixels, and move the selection too", function() {
			TestUtil.testLayerPaintOperation({
				beforeImage, beforeMask,
				pre: selectLShape,
				operation: function() {
					this.move(2, 2, false);
				},
				expectImage: `
					..GG
					.GGG
					GGRR
					GGRG
				`,
				post: function() {
					assert.strictEqual(selectionAsString(this), expectSelection);
				},
				select: "image",
				expectImageToChange: true,
				testCompact: true
			});
		});

		it("should copy only the selected pixels", function() {
			TestUtil.testLayerPaintOperation({
				beforeImage, beforeMask,
				pre: selectLShape,
				operation: function() {
					this.move(2, 2, true);
				},
				expectImage: `
					RRGG
					RGGG
					GGRR
					GGRG
				`,
				select: "image",
				expectImageToChange: true,
				testCompact: true
			});
		});

		it("should restore the original selection when moves are undone", function() {
			let
				artwork = new CPArtwork(4, 4);

			artwork.addLayer("layer");
			artwork.getActiveLayer().image.copyPixelsFrom(TestUtil.colorBitmapFromString(beforeImage));

			selectLShape.call(artwork);

			let
				originalSelection = selectionAsString(artwork);

			// Amended moves
			artwork.move(1, 1, false);
			artwork.move(1, 1, false);

			assert.strictEqual(selectionAsString(artwork), expectSelection);

			artwork.undo();
			assert.strictEqual(selectionAsString(artwork), originalSelection);
			assert(artwork.getActiveLayer().image.equals(TestUtil.colorBitmapFromString(beforeImage)));

			artwork.redo();
			assert.strictEqual(selectionAsString(artwork), expectSelection);
		});

		it("should move only the selected part of a layer mask", function() {
			TestUtil.testLayerPaintOperation({
				beforeImage: `
					....
					....
					....
					....
				`,
				beforeMask: `
					OOO.
					O...
					....
					....
				`,
				pre: selectLShape,
				operation: function() {
					this.move(2, 2, false);
				},
				expectMask: `
					..O.
					....
					..OO
					..O.
				`,
				select: "mask",
				expectMaskToChange: true,
				testCompact: true
			});
		});

		it("should affine transform only the selected pixels, and the selection too", function() {
			let
				artwork = new CPArtwork(4, 4);

			artwork.addLayer("layer");

			let
				layer = artwork.getActiveLayer(),
				before = TestUtil.colorBitmapFromString(beforeImage);

			layer.image.copyPixelsFrom(before);

			selectLShape.call(artwork);

			let
				originalSelection = selectionAsString(artwork),
				transform = new CPTransform();

			transform.translate(2, 2);

			artwork.setTransformInterpolation("sharp");
			assert(artwork.transformAffineBegin());
			artwork.transformAffineAmend(transform);
			artwork.transformAffineFinish();

			let
				expectImage = TestUtil.colorBitmapFromString(`
					..GG
					.GGG
					GGRR
					GGRG
				`);

			assert(TestUtil.bitmapMaxDifference(layer.image, expectImage) === 0, TestUtil.colorBitmapAsString(layer.image));
			assert.strictEqual(selectionAsString(artwork), expectSelection);

			artwork.undo();
			assert(layer.image.equals(before));
			assert.strictEqual(selectionAsString(artwork), originalSelection);

			artwork.redo();
			assert(TestUtil.bitmapMaxDifference(layer.image, expectImage) === 0);
			assert.strictEqual(selectionAsString(artwork), expectSelection);
		});

		it("should turn a rectangular selection into a diamond-shaped mask when rotating it 45 degrees", function() {
			let
				artwork = new CPArtwork(12, 12);

			artwork.addLayer("layer");

			let
				layer = artwork.getActiveLayer(),
				selectRect = new CPRect(3, 3, 9, 9),
				transform = new CPTransform();

			layer.image.clearAll(0xFFFF0000);

			let
				before = layer.image.clone();

			artwork.rectangleSelection(selectRect);

			transform.rotateAroundPoint(Math.PI / 4, 6, 6);

			artwork.setTransformInterpolation("sharp");
			assert(artwork.transformAffineBegin());
			artwork.transformAffineAmend(transform);
			artwork.transformAffineFinish();

			assert(artwork.hasSelection() && !artwork.isSelectionRectangular());

			// The diamond's points stick out past the original square, but its corners are left unselected
			assert.strictEqual(artwork.getSelectionValue(6, 6), 255);
			assert.strictEqual(artwork.getSelectionValue(6, 2), 255);
			assert.strictEqual(artwork.getSelectionValue(2, 6), 255);
			assert.strictEqual(artwork.getSelectionValue(3, 3), 0);
			assert.strictEqual(artwork.getSelectionValue(8, 8), 0);

			let
				selectionBounds = artwork.getSelectionRect();

			assert(selectionBounds.left < 3 && selectionBounds.top < 3 && selectionBounds.right > 9 && selectionBounds.bottom > 9);

			artwork.undo();
			assert(layer.image.equals(before));
			assert(artwork.isSelectionRectangular());
			assert(artwork.getSelectionRect().equals(selectRect));
		});

		it("should keep a rectangular selection rectangular when rotating it 90 degrees", function() {
			let
				artwork = new CPArtwork(12, 12);

			artwork.addLayer("layer");
			artwork.getActiveLayer().image.clearAll(0xFFFF0000);

			let
				transform = new CPTransform();

			artwork.rectangleSelection(new CPRect(2, 4, 10, 8));

			transform.rotateAroundPoint(Math.PI / 2, 6, 6);

			artwork.setTransformInterpolation("sharp");
			assert(artwork.transformAffineBegin());
			artwork.transformAffineAmend(transform);
			artwork.transformAffineFinish();

			assert(artwork.isSelectionRectangular());
			assert(artwork.getSelectionRect().equals(new CPRect(4, 2, 8, 10)), JSON.stringify(artwork.getSelectionRect()));
		});

		describe("resuming a committed affine transform", function() {
			const
				selectRect = new CPRect(3, 3, 9, 9);

			/**
			 * Fill with a pattern which is different in every pixel, so that any misplaced or leftover pixels show up.
			 *
			 * @param {CPColorBmp} image
			 */
			function fillPattern(image) {
				for (let y = 0; y < image.height; y++) {
					for (let x = 0; x < image.width; x++) {
						let
							index = image.offsetOfPixel(x, y);

						image.data[index + CPColorBmp.RED_BYTE_OFFSET] = x * 20;
						image.data[index + CPColorBmp.GREEN_BYTE_OFFSET] = y * 20;
						image.data[index + CPColorBmp.BLUE_BYTE_OFFSET] = 0x80;
						image.data[index + CPColorBmp.ALPHA_BYTE_OFFSET] = 0xFF;
					}
				}
			}

			function makeArtwork() {
				let
					artwork = new CPArtwork(12, 12);

				artwork.addLayer("layer");
				fillPattern(artwork.getActiveLayer().image);

				artwork.rectangleSelection(selectRect);
				artwork.setTransformInterpolation("smooth");

				return artwork;
			}

			function rotation(degrees) {
				let
					transform = new CPTransform();

				transform.rotateAroundPoint(degrees * Math.PI / 180, 6, 6);

				return transform;
			}

			function translation(x, y) {
				let
					transform = new CPTransform();

				transform.translate(x, y);

				return transform;
			}

			/**
			 * Begin a transform, apply the given transform on top of whatever transform it starts with, and commit it.
			 *
			 * @param {CPArtwork} artwork
			 * @param {CPTransform} extra
			 * @returns {CPTransform} The transform that the operation started with
			 */
			function transformFurther(artwork, extra) {
				let
					initial = artwork.transformAffineBegin(),
					transform = extra.clone();

				assert(initial);

				transform.multiply(initial.transform);

				artwork.transformAffineAmend(transform);
				artwork.transformAffineFinish();

				return initial.transform;
			}

			function assertSameDocument(a, b) {
				assert(a.getActiveLayer().image.equals(b.getActiveLayer().image), TestUtil.colorBitmapAsString(a.getActiveLayer().image));
				assert.strictEqual(selectionAsString(a), selectionAsString(b));
			}

			it("should give the same result as doing both transforms at once, without leaving slivers behind", function() {
				let
					twice = makeArtwork(),
					once = makeArtwork(),
					original = twice.getActiveLayer().image.clone();

				transformFurther(twice, rotation(30));

				let
					resumedFrom = transformFurther(twice, rotation(15));

				// We should have resumed from the first transform
				assert.deepStrictEqual(resumedFrom.m, rotation(30).m);

				transformFurther(once, rotation(45));

				assertSameDocument(twice, once);

				// Both transforms are a single undo step
				twice.undo();
				assert(twice.getActiveLayer().image.equals(original));
				assert(twice.isSelectionRectangular() && twice.getSelectionRect().equals(selectRect));
			});

			it("should resume a transform on a new document's background layer", function() {
				// The background layer is made active without setActiveLayer(), which once left the mask editing
				// mode as false where setActiveLayer() would have set it to null, so the resume check failed
				let
					artwork = new CPArtwork(12, 12);

				artwork.addBackgroundLayer();
				fillPattern(artwork.getActiveLayer().image);

				let
					original = artwork.getActiveLayer().image.clone();

				artwork.rectangleSelection(selectRect);
				artwork.setTransformInterpolation("smooth");

				transformFurther(artwork, rotation(30));
				assert.deepStrictEqual(transformFurther(artwork, rotation(-30)).m, rotation(30).m);

				// Rotating back to where we started should restore every pixel
				assert(artwork.getActiveLayer().image.equals(original));
			});

			describe("with a soft-edged selection", function() {
				/**
				 * Moving pixels with a soft-edged selection always leaves some damage behind along the edge of the
				 * selection, even if the pixels end up back where they started (Photoshop does the same).
				 * Resuming a transform must never add to that damage: the result after any number of resumed
				 * transforms should be exactly the same as for a single transform that ends at the same matrix.
				 */
				function makeSoftArtwork() {
					let
						artwork = new CPArtwork(40, 40);

					artwork.addBackgroundLayer();
					fillPattern(artwork.getActiveLayer().image);

					artwork.lassoSelection([{x: 8, y: 9}, {x: 30, y: 6}, {x: 32, y: 31}, {x: 10, y: 28}], CPArtwork.SELECTION_MODE_REPLACE, 2);
					assert(artwork.hasSelection() && !artwork.isSelectionRectangular());

					artwork.setTransformInterpolation("smooth");

					return artwork;
				}

				function rotationAbout20(degrees) {
					let
						transform = new CPTransform();

					transform.rotateAroundPoint(degrees * Math.PI / 180, 20, 20);

					return transform;
				}

				/**
				 * Transform in a single operation, amending it through each of the given transforms in turn.
				 */
				function transformInOneGo(artwork, transforms) {
					assert(artwork.transformAffineBegin());
					transforms.forEach(transform => artwork.transformAffineAmend(transform));
					artwork.transformAffineFinish();
				}

				/**
				 * Transform by each of the given transforms in turn, committing and resuming each time.
				 *
				 * @param {function} [between] - Called between commits
				 */
				function transformResumingEachTime(artwork, transforms, between = () => {}) {
					transforms.forEach((transform, index) => {
						let
							initial = artwork.transformAffineBegin();

						assert.deepStrictEqual(initial.transform.m, index === 0 ? new CPTransform().m : transforms[index - 1].m);

						artwork.transformAffineAmend(transform);
						artwork.transformAffineFinish();

						between();
					});
				}

				const
					steps = [
						rotationAbout20(20),
						translation(15, 0),
						rotationAbout20(-35),
						translation(-1, 2),
						new CPTransform()
					];

				it("should not accumulate damage when transforms are resumed repeatedly", function() {
					let
						resumed = makeSoftArtwork(),
						single = makeSoftArtwork();

					transformResumingEachTime(resumed, steps);
					transformInOneGo(single, steps);

					assertSameDocument(resumed, single);
				});

				it("should not accumulate damage when resuming after undoing a later operation", function() {
					let
						resumed = makeSoftArtwork(),
						single = makeSoftArtwork();

					// Doing something else compacts the transform's undo data, which must be rebuilt on resume
					transformResumingEachTime(resumed, steps, () => {
						resumed.setForegroundColor(0xFF00FF00);
						resumed.floodFill(0, 0);
						resumed.undo();
					});
					transformInOneGo(single, steps);

					assertSameDocument(resumed, single);
				});

				it("should restore the original document when the resumed transforms are undone", function() {
					let
						artwork = makeSoftArtwork(),
						original = artwork.getActiveLayer().image.clone(),
						originalSelection = selectionAsString(artwork);

					transformResumingEachTime(artwork, steps);

					artwork.undo();

					assert(artwork.getActiveLayer().image.equals(original));
					assert.strictEqual(selectionAsString(artwork), originalSelection);
				});
			});

			it("should return to the committed transform when the resumed transform is aborted", function() {
				let
					artwork = makeArtwork(),
					expected = makeArtwork(),
					original = artwork.getActiveLayer().image.clone();

				transformFurther(artwork, rotation(30));
				transformFurther(expected, rotation(30));

				let
					initial = artwork.transformAffineBegin(),
					transform = rotation(15);

				transform.multiply(initial.transform);
				artwork.setTransformInterpolation("sharp");
				artwork.transformAffineAmend(transform);
				artwork.transformAffineAbort();

				assertSameDocument(artwork, expected);

				// The committed transform is still on the undo stack
				artwork.undo();
				assert(artwork.getActiveLayer().image.equals(original));
				assert(artwork.getSelectionRect().equals(selectRect));

				artwork.redo();
				assertSameDocument(artwork, expected);
			});

			it("should not resume the transform of a different layer", function() {
				let
					artwork = makeArtwork(),
					firstLayer = artwork.getActiveLayer();

				artwork.addLayer("second");
				fillPattern(artwork.getActiveLayer().image);

				let
					secondLayer = artwork.getActiveLayer(),
					secondImage = secondLayer.image.clone();

				artwork.setActiveLayer(firstLayer, false);
				transformFurther(artwork, rotation(30));

				// Switching layers isn't an undoable action, so the transform is still on top of the undo stack
				artwork.setActiveLayer(secondLayer, false);
				assert.deepStrictEqual(artwork.transformAffineBegin().transform.m, new CPTransform().m);
				artwork.transformAffineAbort();
				assert(secondLayer.image.equals(secondImage));

				// But we can switch back to resume it
				artwork.setActiveLayer(firstLayer, false);
				assert.deepStrictEqual(artwork.transformAffineBegin().transform.m, rotation(30).m);
				artwork.transformAffineAbort();
			});

			it("should not resume a transform once something else has been done", function() {
				let
					artwork = makeArtwork();

				transformFurther(artwork, rotation(30));

				artwork.rectangleSelection(new CPRect(0, 0, 4, 4));

				assert.deepStrictEqual(artwork.transformAffineBegin().transform.m, new CPTransform().m);
				artwork.transformAffineAbort();
			});

			it("should resume a transform again once the operations done after it have been undone", function() {
				let
					artwork = makeArtwork(),
					expected = makeArtwork();

				transformFurther(artwork, rotation(30));

				// This compacts the transform's undo data, which must be rebuilt when we resume it
				artwork.rectangleSelection(new CPRect(0, 0, 4, 4));
				artwork.setForegroundColor(0xFF00FF00);
				artwork.floodFill(1, 1);

				artwork.undo();
				artwork.undo();

				assert.deepStrictEqual(transformFurther(artwork, rotation(15)).m, rotation(30).m);
				transformFurther(expected, rotation(45));

				assertSameDocument(artwork, expected);
			});

			it("should leave the redo stack intact when a resumed transform is aborted", function() {
				let
					artwork = makeArtwork(),
					original = artwork.getActiveLayer().image.clone();

				transformFurther(artwork, rotation(30));

				let
					transformed = artwork.getActiveLayer().image.clone(),
					transformedSelection = selectionAsString(artwork);

				artwork.rectangleSelection(new CPRect(0, 0, 4, 4));

				let
					laterSelection = selectionAsString(artwork);

				artwork.undo();

				let
					initial = artwork.transformAffineBegin(),
					transform = rotation(15);

				transform.multiply(initial.transform);
				artwork.transformAffineAmend(transform);
				artwork.transformAffineAbort();

				assert(artwork.getActiveLayer().image.equals(transformed));
				assert.strictEqual(selectionAsString(artwork), transformedSelection);

				artwork.redo();
				assert.strictEqual(selectionAsString(artwork), laterSelection);

				artwork.undo();
				artwork.undo();
				assert(artwork.getActiveLayer().image.equals(original));
				assert(artwork.getSelectionRect().equals(selectRect));
			});

			it("should discard the redo stack when a resumed transform is amended and finished", function() {
				let
					artwork = makeArtwork();

				transformFurther(artwork, rotation(30));
				artwork.rectangleSelection(new CPRect(0, 0, 4, 4));
				artwork.undo();
				assert(artwork.isRedoAllowed());

				transformFurther(artwork, rotation(15));

				// The later operation was done to the old result, so it can't be redone on top of the new one
				assert(!artwork.isRedoAllowed());
			});

			it("should be able to bring back pixels that were moved off the canvas, after undoing a later operation", function() {
				let
					artwork = makeArtwork(),
					expected = makeArtwork();

				transformFurther(artwork, translation(20, 0));

				artwork.rectangleSelection(new CPRect(0, 0, 4, 4));
				artwork.undo();

				transformFurther(artwork, translation(-18, 1));
				transformFurther(expected, translation(2, 1));

				assertSameDocument(artwork, expected);
			});

			it("should be able to bring back pixels that were moved completely off the canvas", function() {
				let
					artwork = makeArtwork(),
					expected = makeArtwork();

				transformFurther(artwork, translation(20, 0));

				// Everything we moved is gone, and so is the selection
				assert(!artwork.hasSelection());
				assert.strictEqual(artwork.getActiveLayer().image.getPixel(6, 6) >>> 24, 0);

				transformFurther(artwork, translation(-18, 1));
				transformFurther(expected, translation(2, 1));

				assertSameDocument(artwork, expected);
			});
		});

		it("should not accumulate soft selection edges on a layer mask when an affine transform is amended", function() {
			function makeArtwork() {
				let
					artwork = new CPArtwork(24, 24);

				artwork.addLayer("layer");
				artwork.addLayerMask();
				artwork.setActiveLayer(artwork.getActiveLayer(), true);

				let
					mask = artwork.getActiveLayer().mask;

				// Black mask with a white square to drag around
				mask.clearAll(0);
				mask.clearRect(new CPRect(4, 4, 12, 12), 255);

				artwork.rectangleSelection(new CPRect(4, 4, 12, 12), CPArtwork.SELECTION_MODE_REPLACE, 2);
				assert(!artwork.isSelectionRectangular());

				artwork.setTransformInterpolation("sharp");

				return artwork;
			}

			function translation(x, y) {
				let
					transform = new CPTransform();

				transform.translate(x, y);

				return transform;
			}

			let
				single = makeArtwork(),
				dragged = makeArtwork(),
				originalMask = dragged.getActiveLayer().mask.clone();

			assert(single.transformAffineBegin());
			single.transformAffineAmend(translation(3, 2));
			single.transformAffineFinish();

			// Drag in several small steps that end at the same place, so each amend overlaps the previous result
			assert(dragged.transformAffineBegin());
			[[1, 0], [1, 1], [2, 1], [2, 2], [3, 2]].forEach(([x, y]) => dragged.transformAffineAmend(translation(x, y)));
			dragged.transformAffineFinish();

			let
				expectMask = single.getActiveLayer().mask,
				actualMask = dragged.getActiveLayer().mask;

			assert(TestUtil.bitmapMaxDifference(actualMask, expectMask) === 0, "Soft edges accumulated during the drag");

			dragged.undo();
			assert(actualMask.equals(originalMask));

			dragged.redo();
			assert(TestUtil.bitmapMaxDifference(actualMask, expectMask) === 0);
		});

		it("should flip only the selected pixels, and the selection too", function() {
			TestUtil.testLayerPaintOperation({
				beforeImage: `
					RG..
					B...
					....
					....
				`,
				beforeMask: `
					OOOO
					OOOO
					OOOO
					OOOO
				`,
				pre: function() {
					selectLShape.call(this);
				},
				operation: function() {
					this.hFlip();
				},
				expectImage: `
					GR..
					.B..
					....
					....
				`,
				post: function() {
					assert.strictEqual(selectionAsString(this), stripIndent(`
						OO..
						.O..
						....
						....
					`));
				},
				select: "image",
				expectImageToChange: true,
				testCompact: true
			});
		});
	});
});
