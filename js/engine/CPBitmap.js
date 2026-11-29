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

import CPRect from "../util/CPRect.js";

export default class CPBitmap {
    /**
     *
     * @param width
     * @param height
     * @constructor
     */
    constructor(width, height) {
        // Width and height forced to integers
        this.width = width | 0;
        this.height = height | 0;
    }

    getBounds() {
        return new CPRect(0, 0, this.width, this.height);
    }

    isInside(x, y) {
        return x >= 0 && y >= 0 && x < this.width && y < this.height;
    }

    /**
     * Get the area that a flood fill is allowed to affect: the bitmap's bounds, optionally restricted to the given
     * rectangle.
     *
     * @param {?CPRect} clipRect
     * @param {?CPBitmap} mask - Selection mask which must have the same dimensions as this bitmap
     * @returns {CPRect}
     * @protected
     */
    _getFloodFillClip(clipRect, mask) {
        if (mask && (mask.width !== this.width || mask.height !== this.height)) {
            throw new Error("Flood fill selection mask must have the same dimensions as the bitmap");
        }

        let
            clip = this.getBounds();

        if (clipRect) {
            clip.clipTo(clipRect);
        }

        return clip;
    }
}

