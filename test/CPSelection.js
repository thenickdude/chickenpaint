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

import CPSelection from "../js/engine/CPSelection.js";
import CPColorBmp from "../js/engine/CPColorBmp.js";
import CPGreyBmp from "../js/engine/CPGreyBmp.js";
import CPRect from "../js/util/CPRect.js";
import CPTransform from "../js/util/CPTransform.js";
import TestUtil from "./lib/TestUtil.js";

/**
 * Render the selection as a string of "O" (selected), "." (unselected) and "~" (partially selected).
 *
 * @param {CPSelection} selection
 * @param {int} width
 * @param {int} height
 */
function selectionAsString(selection, width, height) {
	let
		result = "";

	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			let
				value = selection.getValue(x, y);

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
 * Build a selection with the given pattern ("O" selected, "." unselected)
 */
function selectionFromString(text) {
	let
		mask = TestUtil.greyBitmapFromString(text),
		selection = new CPSelection(mask.width, mask.height);

	selection.combineShape(mask, mask.getBounds(), CPSelection.MODE_REPLACE);

	return selection;
}

describe("CPSelection", function() {
	describe("#hasSelection", function() {
		it("should start with nothing selected, and the whole document editable", function() {
			let
				selection = new CPSelection(10, 10);

			assert(!selection.hasSelection());
			assert(selection.getBounds().equals(new CPRect(0, 0, 10, 10)));
			assert(selection.getSelectionRect().isEmpty());
			assert.strictEqual(selection.getValue(5, 5), 255);
		});

		it("should be cleared by clearSelection() even after mask operations", function() {
			let
				selection = new CPSelection(10, 10);

			selection.setSelectionRect(new CPRect(0, 0, 5, 5));
			selection.combineRect(new CPRect(3, 3, 8, 8), CPSelection.MODE_ADD);
			assert(selection.isMask());

			selection.clearSelection();

			assert(!selection.hasSelection());
			assert(selection.getBounds().equals(new CPRect(0, 0, 10, 10)));
		});

		it("should treat setting an empty rectangle as deselecting", function() {
			let
				selection = new CPSelection(10, 10);

			selection.setSelectionRect(new CPRect(1, 1, 3, 3));
			selection.setSelectionRect(new CPRect(0, 0, 0, 0));

			assert(!selection.hasSelection());
			assert(selection.getBounds().equals(new CPRect(0, 0, 10, 10)));
		});
	});

	describe("#combineRect", function() {
		it("should add rectangles", function() {
			let
				selection = new CPSelection(4, 3);

			selection.combineRect(new CPRect(0, 0, 2, 2), CPSelection.MODE_REPLACE);
			selection.combineRect(new CPRect(2, 1, 4, 3), CPSelection.MODE_ADD);

			assert.strictEqual(selectionAsString(selection, 4, 3), stripIndent(`
				OO..
				OOOO
				..OO
			`));
			assert(selection.isMask());
			assert(!selection.isRectangular());
			assert(selection.getSelectionRect().equals(new CPRect(0, 0, 4, 3)));
		});

		it("should subtract rectangles and shrink the bounds", function() {
			let
				selection = new CPSelection(4, 3);

			selection.combineRect(new CPRect(0, 0, 4, 3), CPSelection.MODE_REPLACE);
			selection.combineRect(new CPRect(2, 0, 4, 3), CPSelection.MODE_SUBTRACT);
			selection.combineRect(new CPRect(0, 0, 1, 1), CPSelection.MODE_SUBTRACT);

			assert.strictEqual(selectionAsString(selection, 4, 3), stripIndent(`
				.O..
				OO..
				OO..
			`));
			assert(selection.getSelectionRect().equals(new CPRect(0, 0, 2, 3)));
		});

		it("should simplify back to a rectangle when possible", function() {
			let
				selection = new CPSelection(4, 3);

			selection.combineRect(new CPRect(0, 0, 4, 3), CPSelection.MODE_REPLACE);
			selection.combineRect(new CPRect(2, 0, 4, 3), CPSelection.MODE_SUBTRACT);

			assert(selection.isRectangular());
			assert(selection.getSelectionRect().equals(new CPRect(0, 0, 2, 3)));
		});

		it("should become empty when everything is subtracted", function() {
			let
				selection = new CPSelection(4, 3);

			selection.combineRect(new CPRect(1, 1, 3, 3), CPSelection.MODE_REPLACE);
			selection.combineRect(new CPRect(0, 0, 4, 3), CPSelection.MODE_SUBTRACT);

			assert(!selection.hasSelection());
		});

		it("should not create a selection by subtracting from nothing", function() {
			let
				selection = new CPSelection(4, 3);

			selection.combineRect(new CPRect(1, 1, 3, 3), CPSelection.MODE_SUBTRACT);

			assert(!selection.hasSelection());
		});

		it("should intersect rectangles", function() {
			let
				selection = new CPSelection(4, 3);

			selection.combineRect(new CPRect(0, 0, 3, 3), CPSelection.MODE_REPLACE);
			selection.combineRect(new CPRect(1, 1, 4, 3), CPSelection.MODE_INTERSECT);

			assert(selection.isRectangular());
			assert(selection.getSelectionRect().equals(new CPRect(1, 1, 3, 3)));
		});

		it("should feather the edges of a rectangle", function() {
			let
				selection = new CPSelection(40, 40);

			selection.combineRect(new CPRect(10, 10, 30, 30), CPSelection.MODE_REPLACE, 4);

			assert(selection.isMask());
			assert.strictEqual(selection.getValue(20, 20), 255);
			assert.strictEqual(selection.getValue(0, 0), 0);

			let
				edge = selection.getValue(10, 20);

			assert(edge > 0 && edge < 255, "Edge pixel should be partially selected, was " + edge);

			// Feathering should be symmetric
			assert.strictEqual(selection.getValue(10, 20), selection.getValue(29, 20));
			assert.strictEqual(selection.getValue(20, 10), selection.getValue(20, 29));

			// Should spread outside the original rect too
			assert(selection.getValue(9, 20) > 0);
			assert(selection.getBounds().getWidth() > 20);
		});
	});

	describe("#combinePolygon", function() {
		it("should select the inside of a polygon", function() {
			let
				selection = new CPSelection(10, 10);

			selection.combinePolygon([{x: 2, y: 2}, {x: 8, y: 2}, {x: 8, y: 8}, {x: 2, y: 8}], CPSelection.MODE_REPLACE);

			// Pixel-aligned square should come out as a hard rectangle
			assert(selection.isRectangular());
			assert(selection.getSelectionRect().equals(new CPRect(2, 2, 8, 8)));
		});

		it("should antialias diagonal edges", function() {
			let
				selection = new CPSelection(10, 10);

			selection.combinePolygon([{x: 0, y: 0}, {x: 10, y: 0}, {x: 0, y: 10}], CPSelection.MODE_REPLACE);

			assert(selection.isMask());
			assert.strictEqual(selection.getValue(1, 1), 255);
			assert.strictEqual(selection.getValue(8, 8), 0);

			// Pixel straddling the diagonal edge should be about half selected
			let
				edge = selection.getValue(4, 5);

			assert(edge > 64 && edge < 192, "Edge pixel should be about half selected, was " + edge);
		});

		it("should produce hard edges when antialiasing is disabled", function() {
			let
				selection = new CPSelection(10, 10);

			selection.combinePolygon([{x: 0, y: 0}, {x: 10, y: 0}, {x: 0, y: 10}], CPSelection.MODE_REPLACE, 0, false);

			assert(selection.isMask());

			for (let y = 0; y < 10; y++) {
				for (let x = 0; x < 10; x++) {
					let
						value = selection.getValue(x, y);

					assert(value === 0 || value === 255, "Pixel " + x + "," + y + " should be fully selected or not at all, was " + value);

					// Pixels clearly inside/outside the diagonal edge
					if (x + y <= 8) {
						assert.strictEqual(value, 255);
					} else if (x + y >= 10) {
						assert.strictEqual(value, 0);
					}
				}
			}
		});
	});

	describe("#createColorRangeShape", function() {
		const
			image = TestUtil.colorBitmapFromString(`
				RRXRR
				RRXRR
				XXXXX
				RRXR.
			`);

		it("should select contiguous matching pixels", function() {
			let
				{shape, bounds} = CPSelection.createColorRangeShape(image, 0, 0, 0, true);

			assert.strictEqual(TestUtil.greyBitmapAsString(shape), stripIndent(`
				OO...
				OO...
				.....
				.....
			`));
			assert(bounds.equals(new CPRect(0, 0, 2, 2)));
		});

		it("should select all matching pixels when not contiguous", function() {
			let
				{shape, bounds} = CPSelection.createColorRangeShape(image, 0, 0, 0, false);

			assert.strictEqual(TestUtil.greyBitmapAsString(shape), stripIndent(`
				OO.OO
				OO.OO
				.....
				OO.O.
			`));
			assert(bounds.equals(new CPRect(0, 0, 5, 4)));
		});

		it("should fill around concave shapes", function() {
			let
				uShape = TestUtil.colorBitmapFromString(`
					RXRXR
					RXRXR
					RRRXR
					RXXXR
					RRRRR
				`),
				{shape} = CPSelection.createColorRangeShape(uShape, 0, 0, 0, true);

			assert.strictEqual(TestUtil.greyBitmapAsString(shape), stripIndent(`
				O.O.O
				O.O.O
				OOO.O
				O...O
				OOOOO
			`));
		});

		it("should respect tolerance", function() {
			let
				greys = new CPGreyBmp(4, 1, 8);

			greys.data.set([100, 110, 130, 90]);

			let
				{shape} = CPSelection.createColorRangeShape(greys, 0, 0, 10, false);

			assert.deepStrictEqual(Array.from(shape.data), [255, 255, 0, 255]);
		});

		/**
		 * Make a single-row color image from [r, g, b] or [r, g, b, a] arrays (opaque if alpha is omitted).
		 *
		 * @param {int[][]} colors
		 * @returns {CPColorBmp}
		 */
		function colorRow(colors) {
			let
				image = new CPColorBmp(colors.length, 1);

			colors.forEach(([r, g, b, a = 255], i) => {
				let
					offset = i * CPColorBmp.BYTES_PER_PIXEL;

				image.data[offset + CPColorBmp.RED_BYTE_OFFSET] = r;
				image.data[offset + CPColorBmp.GREEN_BYTE_OFFSET] = g;
				image.data[offset + CPColorBmp.BLUE_BYTE_OFFSET] = b;
				image.data[offset + CPColorBmp.ALPHA_BYTE_OFFSET] = a;
			});

			return image;
		}

		it("should count differences between channels towards the color distance", function() {
			let
				// Each channel of the second pixel is within 32 of the first, but red moved up while blue moved down
				image = colorRow([[100, 100, 100], [120, 100, 80], [130, 130, 130]]),
				{shape} = CPSelection.createColorRangeShape(image, 0, 0, 32, false);

			// Distance of the second pixel is 20 - (-20) = 40, while the third pixel is a uniform shift of 30
			assert.deepStrictEqual(Array.from(shape.data), [255, 0, 255]);
		});

		it("should partially select the pixels bordering the selection by color distance when antialiased", function() {
			let
				seed = [190, 62, 12],
				/*
				 * Seed pixels separated by colors that Photoshop's wand was measured on, with the mask values it
				 * gave them at tolerance 0 (Photoshop rounds slightly differently, so some differ by 1).
				 */
				image = colorRow([
					seed, [255, 255, 255],
					seed, [0, 0, 0],
					seed, [165, 165, 165],
					seed, [134, 111, 148],
					seed, [215, 157, 190],
					seed, [255, 218, 218],
					seed
				]),
				{shape: shape0, bounds} = CPSelection.createColorRangeShape(image, 0, 0, 0, false, true),
				{shape: shape32} = CPSelection.createColorRangeShape(image, 0, 0, 32, false, true);

			assert.deepStrictEqual(Array.from(shape0.data), [255, 12, 255, 65, 255, 77, 255, 63, 255, 77, 255, 49, 255]);
			assert(bounds.equals(new CPRect(0, 0, 13, 1)));

			// Tolerance shifts the ramp (Photoshop gave 44, 96, 110, 96, 108, 80)
			assert.deepStrictEqual(Array.from(shape32.data), [255, 44, 255, 97, 255, 109, 255, 95, 255, 109, 255, 81, 255]);
		});

		it("should only antialias the pixels touching the selection", function() {
			let
				greys = new CPGreyBmp(5, 4, 8);

			greys.data.set([
				100, 100, 150, 150, 150,
				100, 100, 150, 150, 150,
				150, 150, 150, 150, 150,
				150, 150, 150, 150, 150
			]);

			let
				{shape, bounds} = CPSelection.createColorRangeShape(greys, 0, 0, 0, true, true);

			// The ring touching the selection gets 255 - 50, everything beyond it stays unselected
			assert.deepStrictEqual(Array.from(shape.data), [
				255, 255, 205, 0, 0,
				255, 255, 205, 0, 0,
				205, 205, 205, 0, 0,
				0,   0,   0,   0, 0
			]);
			assert(bounds.equals(new CPRect(0, 0, 3, 3)));
		});

		it("should fade the antialiased fringe out at 255 levels past the tolerance", function() {
			let
				seed = [190, 62, 12],
				// Distances 255, 264 (Photoshop gave 32 and 24 at tolerance 32), and 510
				image = colorRow([seed, [59, 186, 129], seed, [99, 96, 185], seed, [0, 255, 255], seed]);

			assert.deepStrictEqual(Array.from(CPSelection.createColorRangeShape(image, 0, 0, 0, false, true).shape.data),
				[255, 0, 255, 0, 255, 0, 255]);
			assert.deepStrictEqual(Array.from(CPSelection.createColorRangeShape(image, 0, 0, 32, false, true).shape.data),
				[255, 32, 255, 23, 255, 0, 255]);
		});

		it("should ignore alpha when the clicked pixel is visible, except that transparent pixels never match", function() {
			let
				seed = [190, 62, 12, 255],
				// Photoshop fully selects the seed color even at alpha 1, and gives white 12 whatever its alpha
				image = colorRow([seed, [190, 62, 12, 1], seed, [190, 62, 12, 0], seed, [255, 255, 255, 128]]),
				{shape} = CPSelection.createColorRangeShape(image, 0, 0, 0, false, true);

			assert.deepStrictEqual(Array.from(shape.data), [255, 255, 255, 0, 255, 12]);

			// A partly transparent clicked pixel works the same way
			image = colorRow([[190, 62, 12, 128], [190, 62, 12, 255], [255, 255, 255, 255], [190, 62, 12, 0]]);

			assert.deepStrictEqual(Array.from(CPSelection.createColorRangeShape(image, 0, 0, 0, false, true).shape.data),
				[255, 255, 12, 0]);
		});

		it("should only select transparent pixels when the clicked pixel is transparent, whatever the tolerance", function() {
			let
				// The colors of transparent pixels don't matter. Photoshop gave the alpha 20 pixel 235 at tolerance 32.
				image = colorRow([[0, 0, 0, 0], [255, 255, 255, 0], [190, 62, 12, 20], [10, 20, 30, 0], [190, 62, 12, 255]]);

			for (let tolerance of [0, 32]) {
				assert.deepStrictEqual(Array.from(CPSelection.createColorRangeShape(image, 0, 0, tolerance, false, true).shape.data),
					[255, 255, 235, 255, 0], "Tolerance " + tolerance);
				assert.deepStrictEqual(Array.from(CPSelection.createColorRangeShape(image, 0, 0, tolerance, false, false).shape.data),
					[255, 255, 0, 255, 0], "Tolerance " + tolerance + " without antialiasing");
			}
		});

		it("should not fully select a matching pixel which only touches the selection diagonally", function() {
			let
				greys = new CPGreyBmp(2, 2, 8);

			greys.data.set([
				100, 0,
				0,   100
			]);

			let
				{shape} = CPSelection.createColorRangeShape(greys, 0, 0, 0, true, true);

			assert.deepStrictEqual(Array.from(shape.data), [
				255, 155,
				155, 254
			]);
		});

		it("should produce a hard edge by default", function() {
			let
				greys = new CPGreyBmp(3, 1, 8);

			greys.data.set([100, 150, 100]);

			assert.deepStrictEqual(Array.from(CPSelection.createColorRangeShape(greys, 0, 0, 0, true).shape.data), [255, 0, 0]);
		});
	});

	describe("#restoreUnselected", function() {
		it("should restore pixels outside a rectangular selection", function() {
			let
				original = TestUtil.colorBitmapFromString(`
					....
					....
				`),
				painted = TestUtil.colorBitmapFromString(`
					RRRR
					RRRR
				`),
				selection = new CPSelection(4, 2);

			selection.setSelectionRect(new CPRect(1, 0, 3, 1));
			selection.restoreUnselected(painted, original, painted.getBounds());

			assert.strictEqual(TestUtil.colorBitmapAsString(painted), stripIndent(`
				.RR.
				....
			`));
		});

		it("should blend partially selected pixels with alpha correctly", function() {
			let
				original = new CPColorBmp(1, 1),
				painted = new CPColorBmp(1, 1),
				mask = new CPGreyBmp(1, 1, 8),
				selection = new CPSelection(1, 1);

			// Transparent white original
			original.data.set([255, 255, 255, 0]);
			// Opaque red paint
			painted.data.set([255, 0, 0, 255]);

			mask.data[0] = 128;
			selection.combineShape(mask, mask.getBounds(), CPSelection.MODE_REPLACE);

			selection.restoreUnselected(painted, original, painted.getBounds());

			// Should be half-opaque red (not pink!)
			assert.deepStrictEqual(Array.from(painted.data), [255, 0, 0, 128]);
		});

		it("should blend greyscale bitmaps", function() {
			let
				original = new CPGreyBmp(3, 1, 8),
				painted = new CPGreyBmp(3, 1, 8),
				mask = new CPGreyBmp(3, 1, 8),
				selection = new CPSelection(3, 1);

			original.data.set([0, 0, 0]);
			painted.data.set([200, 200, 200]);
			mask.data.set([0, 128, 255]);

			selection.combineShape(mask, mask.getBounds(), CPSelection.MODE_REPLACE);
			selection.restoreUnselected(painted, original, painted.getBounds());

			assert.deepStrictEqual(Array.from(painted.data), [0, 100, 200]);
		});
	});

	describe("#getOutline", function() {
		/**
		 * Check that the loop visits the expected vertices in cyclic order (in either direction, starting anywhere).
		 */
		function assertLoopMatches(loop, expected) {
			let
				points = [];

			for (let i = 0; i < loop.length; i += 2) {
				points.push(loop[i] + "," + loop[i + 1]);
			}

			let
				expectedPoints = expected.map(p => p.join(",")),
				candidates = [expectedPoints, expectedPoints.slice().reverse()];

			assert.strictEqual(points.length, expectedPoints.length, "Loop " + points.join(" ") + " has the wrong vertex count");

			let
				matched = candidates.some(candidate => {
					let
						offset = candidate.indexOf(points[0]);

					return offset !== -1 && points.every((p, i) => p === candidate[(i + offset) % candidate.length]);
				});

			assert(matched, "Loop " + points.join(" ") + " doesn't match " + expectedPoints.join(" "));
		}

		/**
		 * Every edge of every loop (including the closing one) should be axis-aligned.
		 */
		function assertLoopsAxisAligned(loops) {
			for (let loop of loops) {
				for (let i = 0; i < loop.length; i += 2) {
					let
						next = (i + 2) % loop.length;

					assert(loop[i] === loop[next] || loop[i + 1] === loop[next + 1], "Diagonal edge in loop");
				}
			}
		}

		it("should trace the boundary of a mask as a closed loop along pixel edges", function() {
			let
				selection = selectionFromString(`
					OO.
					O..
				`),
				outline = selection.getOutline();

			assert.strictEqual(outline.length, 1);
			assertLoopMatches(outline[0], [[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]]);
		});

		it("should give one loop per boundary, including holes", function() {
			let
				selection = selectionFromString(`
					OOO..
					O.O..
					OOO.O
				`),
				outline = selection.getOutline();

			assert.strictEqual(outline.length, 3);
			assertLoopsAxisAligned(outline);

			let
				loopSizes = outline.map(loop => loop.length / 2).sort();

			// Outer square, inner hole, and isolated pixel are all 4-vertex loops
			assert.deepStrictEqual(loopSizes, [4, 4, 4]);
		});

		it("should trace a diagonal staircase as one continuous loop", function() {
			let
				selection = selectionFromString(`
					O...
					OO..
					OOO.
					OOOO
				`),
				outline = selection.getOutline();

			assert.strictEqual(outline.length, 1);
			assertLoopsAxisAligned(outline);
			assertLoopMatches(outline[0], [
				[0, 0], [1, 0], [1, 1], [2, 1], [2, 2], [3, 2], [3, 3], [4, 3], [4, 4], [0, 4]
			]);
		});

		it("should outline a rectangle with its four corners", function() {
			let
				selection = new CPSelection(10, 10);

			selection.setSelectionRect(new CPRect(1, 2, 5, 7));

			assert.deepStrictEqual(selection.getOutline(), [[1, 2, 5, 2, 5, 7, 1, 7]]);
		});
	});

	describe("#invert", function() {
		it("should invert a rectangle into a mask", function() {
			let
				selection = new CPSelection(4, 4);

			selection.setSelectionRect(new CPRect(1, 1, 3, 3));
			selection.invert();

			assert(selection.isMask());
			assert(selection.getBounds().equals(new CPRect(0, 0, 4, 4)));
			assert.strictEqual(selectionAsString(selection, 4, 4), stripIndent(`
				OOOO
				O..O
				O..O
				OOOO
			`));

			selection.invert();

			assert(selection.isRectangular());
			assert(selection.getBounds().equals(new CPRect(1, 1, 3, 3)));
		});

		it("should shrink the bounds to fit the inverted mask", function() {
			let
				selection = selectionFromString(`
					OO..
					OO..
					O...
					O...
				`);

			selection.invert();

			assert.strictEqual(selectionAsString(selection, 4, 4), stripIndent(`
				..OO
				..OO
				.OOO
				.OOO
			`));
			assert(selection.getBounds().equals(new CPRect(1, 0, 4, 4)));
		});

		it("should simplify to a rectangle when the result is rectangular", function() {
			let
				selection = selectionFromString(`
					OO..
					OO..
					OO..
					OO..
				`);

			selection.invert();

			assert(selection.isRectangular());
			assert(selection.getBounds().equals(new CPRect(2, 0, 4, 4)));
		});

		it("should give complementary values to partially selected pixels", function() {
			let
				selection = new CPSelection(40, 40),
				before;

			selection.combineRect(new CPRect(10, 10, 30, 30), CPSelection.MODE_REPLACE, 4);
			before = selection.clone();

			selection.invert();

			for (let y = 0; y < 40; y++) {
				for (let x = 0; x < 40; x++) {
					assert.strictEqual(selection.getValue(x, y), 255 - before.getValue(x, y));
				}
			}

			selection.invert();
			assert(selection.equals(before));
		});

		it("should leave nothing selected after inverting a select-all", function() {
			let
				selection = new CPSelection(4, 4);

			selection.selectAll();
			selection.invert();

			assert(!selection.hasSelection());
		});

		it("should do nothing when nothing is selected", function() {
			let
				selection = new CPSelection(4, 4);

			selection.invert();

			assert(!selection.hasSelection());
		});
	});

	describe("#translate", function() {
		it("should move a mask selection, clipping at the document edges", function() {
			let
				selection = selectionFromString(`
					OO.
					O..
					...
				`);

			selection.translate(2, 1);

			assert.strictEqual(selectionAsString(selection, 3, 3), stripIndent(`
				...
				..O
				..O
			`));
			assert(selection.isRectangular());
		});
	});

	describe("#flip", function() {
		it("should mirror a mask selection within the given rectangle", function() {
			let
				selection = selectionFromString(`
					OO.
					O..
				`);

			selection.flip(true, new CPRect(0, 0, 3, 2));

			assert.strictEqual(selectionAsString(selection, 3, 2), stripIndent(`
				.OO
				..O
			`));
		});
	});

	describe("#transform", function() {
		it("should transform a mask selection", function() {
			let
				selection = selectionFromString(`
					OO..
					O...
					....
					....
				`),
				transform = new CPTransform();

			transform.translate(2, 2);
			selection.transform(transform, false);

			assert.strictEqual(selectionAsString(selection, 4, 4), stripIndent(`
				....
				....
				..OO
				..O.
			`));
		});
	});

	describe("#createDiff", function() {
		it("should convert back and forth between a sequence of selections using only the diffs", function() {
			const
				W = 60, H = 40,
				selection = new CPSelection(W, H),
				history = [selection.clone()],
				diffs = [];

			let
				seed = 12345;

			function random(max) {
				seed = (seed * 1103515245 + 12345) & 0x7FFFFFFF;
				return seed % max;
			}

			function randomRect() {
				let
					x1 = random(W), y1 = random(H);

				return new CPRect(x1, y1, x1 + random(W - x1) + 1, y1 + random(H - y1) + 1);
			}

			for (let i = 0; i < 60; i++) {
				let
					before = selection.clone(),
					mode = random(4);

				switch (random(7)) {
					case 0:
						selection.clearSelection();
					break;
					case 1:
						selection.selectAll();
					break;
					case 2:
						selection.combineRect(randomRect(), mode);
					break;
					case 3:
						selection.combineRect(randomRect(), mode, random(4));
					break;
					case 4:
						selection.combinePolygon([
							{x: random(W), y: random(H)}, {x: random(W), y: random(H)}, {x: random(W), y: random(H)}
						], mode, random(3));
					break;
					case 5:
						selection.translate(random(10) - 5, random(10) - 5);
					break;
					case 6:
						selection.invert();
					break;
				}

				diffs.push(CPSelection.createDiff(before, selection));
				history.push(selection.clone());
			}

			// Undo everything
			for (let i = diffs.length - 1; i >= 0; i--) {
				selection.applyDiff(diffs[i], false);
				assert(selection.equals(history[i]), "Undo step " + i + " didn't match");
			}

			// Redo everything
			for (let i = 0; i < diffs.length; i++) {
				selection.applyDiff(diffs[i], true);
				assert(selection.equals(history[i + 1]), "Redo step " + i + " didn't match");
			}
		});

		it("should only store the pixels that changed", function() {
			let
				selection = new CPSelection(200, 200);

			selection.combinePolygon([{x: 0, y: 0}, {x: 150, y: 10}, {x: 20, y: 160}], CPSelection.MODE_REPLACE, 2);

			let
				before = selection.clone();

			selection.combineRect(new CPRect(180, 180, 190, 190), CPSelection.MODE_ADD);

			let
				diff = CPSelection.createDiff(before, selection);

			assert.strictEqual(CPSelection.getDiffMemorySize(diff), 10 * 10);
			assert(diff.xorRect.equals(new CPRect(180, 180, 190, 190)));
		});

		it("should store no pixels for changes between rectangles", function() {
			let
				selection = new CPSelection(200, 200);

			selection.setSelectionRect(new CPRect(10, 10, 50, 50));

			let
				before = selection.clone();

			selection.setSelectionRect(new CPRect(20, 20, 150, 150));

			let
				diff = CPSelection.createDiff(before, selection);

			assert.strictEqual(CPSelection.getDiffMemorySize(diff), 0);
			assert(!CPSelection.diffIsEmpty(diff));
		});
	});

	describe("#saveState", function() {
		it("should round-trip through saveState/restoreState", function() {
			let
				selection = selectionFromString(`
					OO..
					O..O
				`),
				state = selection.saveState(),
				other = new CPSelection(4, 2);

			assert(state.mask.width === 4 && state.mask.height === 2);

			other.restoreState(state);

			assert(other.equals(selection));
			assert.strictEqual(selectionAsString(other, 4, 2), selectionAsString(selection, 4, 2));

			// Modifying the restored selection should not affect the saved state
			other.clearSelection();
			assert(CPSelection.statesEqual(state, selection.saveState()));
		});
	});
});
