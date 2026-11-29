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

import CPRect from "../js/util/CPRect.js";

import assert from "assert";
import CPGreyBmp from "../js/engine/CPGreyBmp.js";

/**
 * Convert a distance along a Hilbert curve which fills an n x n grid (n a power of 2) into grid coordinates.
 *
 * @param {int} n
 * @param {int} d
 * @returns {{x: int, y: int}}
 */
function hilbertDistanceToPoint(n, d) {
    let
        x = 0, y = 0;

    for (let s = 1; s < n; s *= 2) {
        let
            rx = 1 & (d >> 1),
            ry = 1 & (d ^ rx);

        if (ry === 0) {
            if (rx === 1) {
                x = s - 1 - x;
                y = s - 1 - y;
            }
            [x, y] = [y, x];
        }

        x += s * rx;
        y += s * ry;
        d >>= 2;
    }

    return {x, y};
}

/**
 * Draw a Hilbert curve of the given order as a one-pixel-wide corridor of corridorValue on a background of wallValue.
 * Curve cells are placed on odd pixel coordinates, with the gaps between consecutive cells filled in, and a one pixel
 * wall around the edge, so the bitmap is (2^order * 2 + 1) pixels square.
 *
 * Since the curve is a single path which visits every cell, both the corridor and the walls are each a single
 * connected region (a "perfect maze").
 *
 * @param {int} order
 * @param {int} wallValue
 * @param {int} corridorValue
 * @returns {CPGreyBmp}
 */
function hilbertMaze(order, wallValue, corridorValue) {
    let
        n = 1 << order,
        size = n * 2 + 1,
        bitmap = new CPGreyBmp(size, size, 8),
        prev = null;

    bitmap.clearAll(wallValue);

    for (let d = 0; d < n * n; d++) {
        let
            p = hilbertDistanceToPoint(n, d);

        bitmap.data[bitmap.offsetOfPixel(p.x * 2 + 1, p.y * 2 + 1)] = corridorValue;

        if (prev) {
            assert.strictEqual(Math.abs(p.x - prev.x) + Math.abs(p.y - prev.y), 1);
            bitmap.data[bitmap.offsetOfPixel(p.x + prev.x + 1, p.y + prev.y + 1)] = corridorValue;
        }

        prev = p;
    }

    return bitmap;
}

/**
 * Check that the bitmap is the same as the original except that pixels of fromValue have all become toValue.
 *
 * @param {CPGreyBmp} bitmap
 * @param {CPGreyBmp} original
 * @param {int} fromValue
 * @param {int} toValue
 */
function assertAllReplaced(bitmap, original, fromValue, toValue) {
    let
        wrong = 0;

    for (let i = 0; i < original.data.length; i++) {
        let
            expected = original.data[i] === fromValue ? toValue : original.data[i];

        if (bitmap.data[i] !== expected) {
            wrong++;
        }
    }

    assert.strictEqual(wrong, 0, wrong + " pixels have the wrong value");
}

function assertBitmapFilledWith(bitmap, fillValue) {
    for (let y = 0; y < bitmap.height; y++) {
        for (let x = 0; x < bitmap.width; x++) {
            assert(bitmap.getPixel(x, y) === fillValue);
        }
    }
}

describe("CPGreyBmp", function() {
    describe("#clearAll", function() {
        it("should fill the whole bitmap with the specified 32-bit value", function() {
            const
                bmp = new CPGreyBmp(13, 7, 32),
                fillValue = 0x98765432;

            bmp.clearAll(fillValue);
            assertBitmapFilledWith(bmp, fillValue);
        });
    });

    describe("#clearRect", function() {
        it("should fill the whole bitmap if the specified rectangle would cover it all", function() {
            const
                bmp = new CPGreyBmp(13, 7, 32),
                fillValue = 0x98765432;

            bmp.clearRect(new CPRect(-2, -5, 15, 10), fillValue);
            assertBitmapFilledWith(bmp, fillValue);
        });

        it("should fill the just the specified rectangle", function() {
            const
                bitmap = new CPGreyBmp(13, 7, 8),
                fillRect = new CPRect(1, 1, 5, 5),
                fillValue = 0xFF;

            bitmap.clearRect(fillRect, fillValue);

            for (let y = 0; y < bitmap.height; y++) {
                for (let x = 0; x < bitmap.width; x++) {
                    let
                        insideRect = fillRect.containsPoint({x, y});

                    assert(bitmap.getPixel(x, y) === (insideRect ? fillValue : 0x00));
                }
            }
        });
    });

    describe("#floodFill", function() {
        const
            WALL = 0x00,
            CORRIDOR = 0x80,
            FILL = 0xFF,
            ORDER = 8; // 513 x 513 pixels

        it("should fill the whole of a long winding Hilbert curve corridor, and nothing else", function() {
            let
                original = hilbertMaze(ORDER, WALL, CORRIDOR),
                bitmap = original.clone(),
                n = 1 << ORDER,
                // Start in the middle of the curve so the fill has to travel in both directions
                start = hilbertDistanceToPoint(n, n * n / 2);

            bitmap.floodFill(start.x * 2 + 1, start.y * 2 + 1, FILL);

            assertAllReplaced(bitmap, original, CORRIDOR, FILL);
        });

        it("should fill the whole of the heavily branching walls around a Hilbert curve, and nothing else", function() {
            let
                original = hilbertMaze(ORDER, WALL, CORRIDOR),
                bitmap = original.clone();

            // Start in the corner of the outer wall
            bitmap.floodFill(0, 0, FILL);

            assertAllReplaced(bitmap, original, WALL, FILL);
        });
    });

    describe("#clearAll", function() {
        it("should fill the whole bitmap", function() {
            const
                bmp = new CPGreyBmp(13, 7, 32),
                fillValue = 0x98765432;

            bmp.clearAll(fillValue);
            assertBitmapFilledWith(bmp, fillValue);
        });
    });
});
