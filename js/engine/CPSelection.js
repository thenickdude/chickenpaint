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
import CPGreyBmp from "./CPGreyBmp.js";
import CPColorBmp from "./CPColorBmp.js";
import {createCanvas} from "../util/Canvas.js";

const
    SELECTED_VAL = 0xFF,

    /**
     * Mask values at or above this are considered to be "inside" the selection for the purpose of drawing the
     * selection outline.
     */
    OUTLINE_THRESHOLD = 128,

    /**
     * Nothing is selected (which means the whole document is editable)
     */
    KIND_NONE = 0,

    /**
     * A hard-edged rectangle is selected (stored in _rect, no mask)
     */
    KIND_RECT = 1,

    /**
     * An arbitrary 8-bit selection mask (_mask), with _rect holding the tight bounds of its non-zero pixels
     */
    KIND_MASK = 2;

/**
 * @typedef {Object} CPSelectionState
 *
 * A compact snapshot of a selection for storage in the undo history (the mask is cropped to the selection bounds).
 *
 * @property {int} kind
 * @property {CPRect} rect
 * @property {?CPGreyBmp} mask
 */

/**
 * @typedef {Object} CPSelectionDiff
 *
 * A compact record of the change between two selections, for the undo history (see CPSelection.createDiff()).
 *
 * @property {int} beforeKind
 * @property {CPRect} beforeRect
 * @property {int} afterKind
 * @property {CPRect} afterRect
 * @property {CPRect} xorRect - The area of the document covered by xor (empty if xor is null)
 * @property {?CPGreyBmp} xor - Before mask XOR after mask, cropped to the area where they differ. Null if they
 * don't differ, or if neither selection is a mask.
 */

/**
 * The document's current selection.
 *
 * The selection is either empty (nothing is selected, which is equivalent to the whole document being selected for
 * editing purposes), a hard-edged rectangle, or an 8-bit mask where 0 is unselected, 255 is fully selected, and values
 * in between are partially selected (soft edges).
 */
export default class CPSelection {

    /**
     * @param {int} width
     * @param {int} height
     */
    constructor(width, height) {
        /**
         * @type {int}
         * @private
         */
        this._width = width;

        /**
         * @type {int}
         * @private
         */
        this._height = height;

        /**
         * @type {int}
         * @private
         */
        this._kind = KIND_NONE;

        /**
         * For KIND_RECT the selected rectangle, for KIND_MASK the bounds of the non-zero area of the mask, otherwise
         * empty.
         *
         * @type {CPRect}
         * @private
         */
        this._rect = new CPRect(0, 0, 0, 0);

        /**
         * Only valid for KIND_MASK. Same dimensions as the document. Pixels outside _rect are guaranteed to be zero.
         *
         * @type {?CPGreyBmp}
         * @private
         */
        this._mask = null;

        /**
         * Cached outline segments (see getOutline()), or null if they need to be recomputed.
         *
         * @type {?number[]}
         * @private
         */
        this._outline = null;
    }

    /**
     * @returns {CPRect}
     */
    getDocumentBounds() {
        return new CPRect(0, 0, this._width, this._height);
    }

    /**
     * True if anything is selected.
     *
     * @returns {boolean}
     */
    hasSelection() {
        return this._kind !== KIND_NONE;
    }

    /**
     * True if the selection is a simple hard-edged rectangle.
     *
     * @returns {boolean}
     */
    isRectangular() {
        return this._kind === KIND_RECT;
    }

    /**
     * True if the selection is an arbitrary mask (non-rectangular or soft-edged).
     *
     * @returns {boolean}
     */
    isMask() {
        return this._kind === KIND_MASK;
    }

    /**
     * Get the rectangle that encloses the selection, or an empty rectangle if nothing is selected.
     *
     * For a rectangular selection this is exactly the selected rectangle.
     *
     * @returns {CPRect}
     */
    getSelectionRect() {
        return this._rect.clone();
    }

    /**
     * Get the bounding rectangle that encloses the selection (if nothing is selected the whole document's bounds are
     * returned, since everything is editable).
     *
     * @returns {CPRect}
     */
    getBounds() {
        if (this._kind === KIND_NONE) {
            return this.getDocumentBounds();
        }
        return this._rect.clone();
    }

    /**
     * Get the selection value (0-255) of the given pixel. If nothing is selected, every pixel is fully selected.
     *
     * @param {int} x
     * @param {int} y
     * @returns {int}
     */
    getValue(x, y) {
        switch (this._kind) {
            case KIND_NONE:
                return SELECTED_VAL;
            case KIND_RECT:
                return this._rect.containsPoint({x, y}) ? SELECTED_VAL : 0;
            case KIND_MASK:
                if (x < 0 || y < 0 || x >= this._width || y >= this._height) {
                    return 0;
                }
                return this._mask.data[this._mask.offsetOfPixel(x, y)];
        }
    }

    /**
     * Get a copy of the selection mask within the given rectangle of the document, or null if nothing is selected.
     *
     * @param {CPRect} rect
     * @returns {?CPGreyBmp}
     */
    getMaskCrop(rect) {
        if (this._kind === KIND_NONE) {
            return null;
        }

        let
            result = new CPGreyBmp(rect.getWidth(), rect.getHeight(), 8);

        if (this._kind === KIND_RECT) {
            let
                selected = this._rect.getIntersection(rect);

            selected.translate(-rect.left, -rect.top);
            result.clearRect(selected, SELECTED_VAL);
        } else {
            result.copyBitmapRect(this._mask, 0, 0, rect);
        }

        return result;
    }

    clearSelection() {
        this._kind = KIND_NONE;
        this._rect.makeEmpty();
        this._mask = null;
        this._changed();
    }

    selectAll() {
        this.setSelectionRect(this.getDocumentBounds());
    }

    /**
     * Invert the selection, so selected pixels become unselected and vice versa (partially-selected pixels get the
     * complementary value).
     *
     * If nothing is selected this does nothing, since there's no selection to invert. Inverting a selection of the
     * whole document leaves nothing selected.
     */
    invert() {
        if (this._kind === KIND_NONE) {
            return;
        }

        this._convertToMask();

        let
            data = this._mask.data;

        for (let i = 0; i < data.length; i++) {
            data[i] = SELECTED_VAL - data[i];
        }

        this._rect.set(this.getDocumentBounds());
        this._normalize(this._rect);
    }

    /**
     * Replace the selection with the given rectangle (an empty rectangle clears the selection).
     *
     * @param {CPRect} r
     */
    setSelectionRect(r) {
        r = r.clone().clipTo(this.getDocumentBounds());

        if (r.isEmpty()) {
            this.clearSelection();
        } else {
            this._kind = KIND_RECT;
            this._rect.set(r);
            this._mask = null;
            this._changed();
        }
    }

    /**
     * Combine a rectangle into the selection.
     *
     * @param {CPRect} r
     * @param {int} mode - A CPSelection.MODE_* constant
     * @param {number} [feather=0] - Feather radius in pixels
     */
    combineRect(r, mode, feather = 0) {
        r = r.clone().clipTo(this.getDocumentBounds());

        if (feather <= 0) {
            if (mode === CPSelection.MODE_REPLACE || mode === CPSelection.MODE_ADD && !this.hasSelection()) {
                this.setSelectionRect(r);
                return;
            }
            if (r.isEmpty()) {
                // Adding/subtracting nothing is a no-op, but intersecting with nothing leaves nothing
                if (mode === CPSelection.MODE_INTERSECT) {
                    this.clearSelection();
                }
                return;
            }
        }

        let
            shape = new CPGreyBmp(this._width, this._height, 8);

        shape.clearRect(r, SELECTED_VAL);

        this.combineShape(shape, r, mode, feather);
    }

    /**
     * Combine a polygon into the selection.
     *
     * @param {{x: number, y: number}[]} points - Polygon vertices in document coordinates
     * @param {int} mode - A CPSelection.MODE_* constant
     * @param {number} [feather=0] - Feather radius in pixels
     * @param {boolean} [antialias=true] - False to select each pixel either fully or not at all
     */
    combinePolygon(points, mode, feather = 0, antialias = true) {
        let
            shape = new CPGreyBmp(this._width, this._height, 8),
            bounds = CPSelection.rasterizePolygon(points, shape, antialias);

        this.combineShape(shape, bounds, mode, feather);
    }

    /**
     * Combine the given shape mask into the selection.
     *
     * @param {CPGreyBmp} shape - 8-bit mask the same size as the document. Ownership of this bitmap passes to us, so
     * the caller should not use it afterwards.
     * @param {CPRect} shapeBounds - The pixels of the shape outside this rectangle must be zero.
     * @param {int} mode - A CPSelection.MODE_* constant
     * @param {number} [feather=0] - Feather radius in pixels, to be applied to the shape before combining.
     */
    combineShape(shape, shapeBounds, mode, feather = 0) {
        shapeBounds = shapeBounds.clone().clipTo(this.getDocumentBounds());

        if (feather > 0 && !shapeBounds.isEmpty()) {
            shapeBounds = CPSelection.featherShape(shape, shapeBounds, feather);
        }

        if (mode === CPSelection.MODE_REPLACE || mode === CPSelection.MODE_ADD && !this.hasSelection()) {
            this._kind = KIND_MASK;
            this._mask = shape;
            this._rect.set(shapeBounds);

            this._normalize(shapeBounds);
            return;
        }

        if (!this.hasSelection()) {
            // Subtracting from/intersecting with nothing gives nothing
            return;
        }

        this._convertToMask();

        let
            maskData = this._mask.data,
            shapeData = shape.data,
            searchRect;

        switch (mode) {
            case CPSelection.MODE_ADD:
                searchRect = this._rect.getUnion(shapeBounds);

                for (let y = shapeBounds.top; y < shapeBounds.bottom; y++) {
                    for (let x = shapeBounds.left, index = this._mask.offsetOfPixel(x, y); x < shapeBounds.right; x++, index++) {
                        if (shapeData[index] > maskData[index]) {
                            maskData[index] = shapeData[index];
                        }
                    }
                }
            break;
            case CPSelection.MODE_SUBTRACT:
                searchRect = this._rect.clone();

                let
                    subtractRect = this._rect.getIntersection(shapeBounds);

                for (let y = subtractRect.top; y < subtractRect.bottom; y++) {
                    for (let x = subtractRect.left, index = this._mask.offsetOfPixel(x, y); x < subtractRect.right; x++, index++) {
                        maskData[index] = (maskData[index] * (255 - shapeData[index]) + 127) / 255;
                    }
                }
            break;
            case CPSelection.MODE_INTERSECT:
                searchRect = this._rect.clone();

                for (let y = searchRect.top; y < searchRect.bottom; y++) {
                    for (let x = searchRect.left, index = this._mask.offsetOfPixel(x, y); x < searchRect.right; x++, index++) {
                        maskData[index] = (maskData[index] * shapeData[index] + 127) / 255;
                    }
                }
            break;
            default:
                throw new Error("Bad selection mode " + mode);
        }

        this._rect.set(searchRect);
        this._normalize(searchRect);
    }

    /**
     * Move the selection by the given offset. Parts of the selection which leave the document are discarded.
     *
     * @param {int} offsetX
     * @param {int} offsetY
     */
    translate(offsetX, offsetY) {
        switch (this._kind) {
            case KIND_RECT:
                this.setSelectionRect(this._rect.getTranslated(offsetX, offsetY));
            break;
            case KIND_MASK:
                let
                    oldMask = this._mask,
                    newRect = this._rect.getTranslated(offsetX, offsetY).clipTo(this.getDocumentBounds());

                this._mask = new CPGreyBmp(this._width, this._height, 8);
                this._mask.copyBitmapRect(oldMask, this._rect.left + offsetX, this._rect.top + offsetY, this._rect);
                this._rect.set(newRect);

                this._normalize(newRect);
            break;
        }
    }

    /**
     * Mirror the selection within the given rectangle.
     *
     * @param {boolean} horizontal - True to flip horizontally, false to flip vertically
     * @param {CPRect} rect
     */
    flip(horizontal, rect) {
        if (this._kind === KIND_NONE) {
            return;
        }

        this._convertToMask();

        let
            source = this._mask.clone();

        rect = rect.clone().clipTo(this.getDocumentBounds());

        if (horizontal) {
            this._mask.copyRegionHFlip(rect, source);
        } else {
            this._mask.copyRegionVFlip(rect, source);
        }

        this._rect.union(rect);
        this._normalize(this._rect);
    }

    /**
     * Transform the selection by the given affine transform.
     *
     * @param {CPTransform} affineTransform
     * @param {boolean} smooth - True to use smooth (bilinear) interpolation, false for nearest-neighbor.
     */
    transform(affineTransform, smooth) {
        if (this._kind === KIND_NONE) {
            return;
        }

        let
            srcRect = this._rect.clone(),
            sourceCanvas = createCanvas(srcRect.getWidth(), srcRect.getHeight()),
            sourceContext = sourceCanvas.getContext("2d"),
            sourceImageData = sourceContext.createImageData(srcRect.getWidth(), srcRect.getHeight()),

            destCanvas = createCanvas(this._width, this._height),
            destContext = destCanvas.getContext("2d"),

            maskCrop = this.getMaskCrop(srcRect);

        for (let i = 0, j = CPColorBmp.ALPHA_BYTE_OFFSET; i < maskCrop.data.length; i++, j += CPColorBmp.BYTES_PER_PIXEL) {
            sourceImageData.data[j] = maskCrop.data[i];
        }

        sourceContext.putImageData(sourceImageData, 0, 0);

        if ("imageSmoothingEnabled" in destContext) {
            destContext.imageSmoothingEnabled = smooth;
        }

        destContext.setTransform(
            affineTransform.m[0], affineTransform.m[1], affineTransform.m[2],
            affineTransform.m[3], affineTransform.m[4], affineTransform.m[5]
        );
        destContext.drawImage(sourceCanvas, srcRect.left, srcRect.top);

        let
            dstCorners = srcRect.toPoints();

        affineTransform.transformPoints(dstCorners);

        let
            dstRect = CPRect.createBoundingBox(dstCorners).roundContain().clipTo(this.getDocumentBounds()),
            newMask = new CPGreyBmp(this._width, this._height, 8);

        if (!dstRect.isEmpty()) {
            let
                destImageData = destContext.getImageData(dstRect.left, dstRect.top, dstRect.getWidth(), dstRect.getHeight()),
                srcIndex = CPColorBmp.ALPHA_BYTE_OFFSET;

            for (let y = dstRect.top; y < dstRect.bottom; y++) {
                for (let x = dstRect.left, dstIndex = newMask.offsetOfPixel(x, y); x < dstRect.right; x++, dstIndex++, srcIndex += CPColorBmp.BYTES_PER_PIXEL) {
                    newMask.data[dstIndex] = destImageData.data[srcIndex];
                }
            }
        }

        this._kind = KIND_MASK;
        this._mask = newMask;
        this._rect.set(dstRect);
        this._normalize(dstRect);
    }

    /**
     * For pixels within the given rect of the document, restore pixels of the dest image from the original image where
     * they lie outside the selection. Partially-selected pixels are blended between the two.
     *
     * This is how painting operations are clipped to the selection: they paint freely, then this is called to
     * revert the parts of their changes that lie outside the selection.
     *
     * The original must be the image as it was before the painting operation began (i.e. this operation is
     * idempotent as long as every pixel in the rect was either untouched or recomputed from the original since the
     * last call).
     *
     * @param {(CPColorBmp|CPGreyBmp)} dest
     * @param {(CPColorBmp|CPGreyBmp)} original
     * @param {CPRect} rect
     */
    restoreUnselected(dest, original, rect) {
        if (this._kind === KIND_NONE) {
            return;
        }

        rect = rect.clone().clipTo(this.getDocumentBounds());

        if (rect.isEmpty()) {
            return;
        }

        // Areas entirely outside the selection bounds can be simply restored
        for (let outside of CPRect.subtract(rect, this._rect)) {
            dest.copyBitmapRect(original, outside.left, outside.top, outside);
        }

        if (this._kind === KIND_MASK) {
            let
                inside = rect.getIntersection(this._rect);

            if (!inside.isEmpty()) {
                dest.restoreUnmasked(original, this._mask, inside);
            }
        }
    }

    /**
     * Flood fill the given document-sized bitmap starting from the given point.
     *
     * Partially-selected pixels are filled at full strength, use restoreUnselected() afterwards to blend them.
     *
     * @param {(CPColorBmp|CPGreyBmp)} bitmap
     * @param {int} x
     * @param {int} y
     * @param {int} color
     */
    floodFill(bitmap, x, y, color) {
        switch (this._kind) {
            case KIND_NONE:
                bitmap.floodFill(x, y, color);
            break;
            case KIND_RECT:
                bitmap.floodFill(x, y, color, this._rect);
            break;
            case KIND_MASK:
                bitmap.floodFill(x, y, color, this._rect, this._mask);
            break;
        }
    }

    /**
     * Erase the selected pixels from the given document-sized bitmap (partially-selected pixels are partially
     * erased). Does nothing if nothing is selected.
     *
     * @param {(CPColorBmp|CPGreyBmp)} bitmap
     * @param {int} emptyValue - The value to erase to: for a CPGreyBmp the grey value, for a CPColorBmp the ARGB
     * color used for erasing a hard rectangle (soft selections erase by reducing pixel alpha instead).
     */
    eraseSelected(bitmap, emptyValue) {
        switch (this._kind) {
            case KIND_RECT:
                bitmap.clearRect(this._rect, emptyValue);
            break;
            case KIND_MASK:
                if (bitmap instanceof CPColorBmp) {
                    bitmap.eraseByMask(this._mask, this._rect);
                } else {
                    bitmap.eraseByMask(this._mask, this._rect, emptyValue);
                }
            break;
        }
    }

    /**
     * Given a bitmap which holds a copy of the given rectangle of the document, remove the parts of it which lie
     * outside the selection (for color bitmaps the alpha is reduced, for greyscale the values are blended towards
     * black). Does nothing if nothing is selected.
     *
     * @param {(CPColorBmp|CPGreyBmp)} bitmap
     * @param {CPRect} rect - The area of the document that the bitmap was copied from
     */
    maskCroppedBitmap(bitmap, rect) {
        if (this._kind === KIND_NONE || this._kind === KIND_RECT && rect.isInside(this._rect)) {
            return;
        }

        let
            maskCrop = this.getMaskCrop(rect),
            localRect = bitmap.getBounds();

        if (bitmap instanceof CPColorBmp) {
            bitmap.multiplyAlphaByMask(maskCrop, localRect);
        } else {
            bitmap.restoreUnmasked(new CPGreyBmp(bitmap.width, bitmap.height, 8), maskCrop, localRect);
        }
    }

    /**
     * Get an outline of the selection (the boundary between pixels that are at least 50% selected and those that
     * are not), as a list of closed loops running along pixel edges in document coordinates.
     *
     * Each loop is a flat array of vertices [x0, y0, x1, y1, ...], with an implied edge from the last vertex back to
     * the first. Consecutive vertices are always joined by a horizontal or vertical line.
     *
     * The result is cached, so don't modify it.
     *
     * @returns {number[][]}
     */
    getOutline() {
        if (this._outline) {
            return this._outline;
        }

        let
            r = this._rect;

        switch (this._kind) {
            case KIND_RECT:
                this._outline = [[r.left, r.top, r.right, r.top, r.right, r.bottom, r.left, r.bottom]];
            break;
            case KIND_MASK:
                this._outline = CPSelection._chainSegmentsIntoLoops(this._traceMaskOutlineSegments(), this._width);
            break;
            default:
                this._outline = [];
        }

        return this._outline;
    }

    /**
     * Find the edges between pixels inside and outside the selection, merged into maximal horizontal and vertical
     * runs.
     *
     * @returns {number[]} Flat array of segments [x1, y1, x2, y2, ...]
     * @private
     */
    _traceMaskOutlineSegments() {
        const
            result = [],
            r = this._rect,
            mask = this._mask,
            data = mask.data,
            width = r.getWidth(),

            /*
             * For each vertical pixel edge (at x = r.left ... r.right) the y coordinate where the current run of
             * edge began, or -1 if there's no run in progress.
             */
            verticalRunStart = new Int32Array(width + 1).fill(-1),

            isInside = (x, y) => x >= r.left && x < r.right && y >= r.top && y < r.bottom
                && data[mask.offsetOfPixel(x, y)] >= OUTLINE_THRESHOLD;

        for (let y = r.top; y <= r.bottom; y++) {
            // Horizontal edges along the top of row y
            let
                runStart = -1;

            for (let x = r.left; x <= r.right; x++) {
                let
                    edge = x < r.right && isInside(x, y - 1) !== isInside(x, y);

                if (edge) {
                    if (runStart === -1) {
                        runStart = x;
                    }
                } else if (runStart !== -1) {
                    result.push(runStart, y, x, y);
                    runStart = -1;
                }
            }

            // Vertical edges along the left of each pixel in row y
            for (let x = r.left; x <= r.right; x++) {
                let
                    edge = y < r.bottom && isInside(x - 1, y) !== isInside(x, y),
                    i = x - r.left;

                if (edge) {
                    if (verticalRunStart[i] === -1) {
                        verticalRunStart[i] = y;
                    }
                } else if (verticalRunStart[i] !== -1) {
                    result.push(x, verticalRunStart[i], x, y);
                    verticalRunStart[i] = -1;
                }
            }
        }

        return result;
    }

    /**
     * Join up boundary segments end-to-end into closed loops (every vertex of a region boundary is shared by an even
     * number of segments, so the walk always returns to its starting point).
     *
     * @param {number[]} segments - Flat array of [x1, y1, x2, y2, ...]
     * @param {int} width - Width of the document (for building vertex keys)
     * @returns {number[][]}
     * @private
     */
    static _chainSegmentsIntoLoops(segments, width) {
        const
            segmentCount = segments.length / 4,
            keyOf = (x, y) => y * (width + 1) + x,

            /**
             * Map from vertex key to the indices of the segments which touch that vertex
             *
             * @type {Map<int, int[]>}
             */
            segmentsAtVertex = new Map(),
            used = new Uint8Array(segmentCount),
            loops = [];

        const addToVertex = (key, segmentIndex) => {
            let
                list = segmentsAtVertex.get(key);

            if (list) {
                list.push(segmentIndex);
            } else {
                segmentsAtVertex.set(key, [segmentIndex]);
            }
        };

        for (let i = 0; i < segmentCount; i++) {
            addToVertex(keyOf(segments[i * 4], segments[i * 4 + 1]), i);
            addToVertex(keyOf(segments[i * 4 + 2], segments[i * 4 + 3]), i);
        }

        for (let first = 0; first < segmentCount; first++) {
            if (used[first]) {
                continue;
            }

            used[first] = 1;

            let
                startX = segments[first * 4], startY = segments[first * 4 + 1],
                curX = segments[first * 4 + 2], curY = segments[first * 4 + 3],
                loop = [startX, startY];

            while (curX !== startX || curY !== startY) {
                loop.push(curX, curY);

                let
                    candidates = segmentsAtVertex.get(keyOf(curX, curY)),
                    next = -1;

                for (let candidate of candidates) {
                    if (!used[candidate]) {
                        next = candidate;
                        break;
                    }
                }

                if (next === -1) {
                    // Shouldn't happen for a closed boundary
                    break;
                }

                used[next] = 1;

                // Continue to whichever end of the next segment we aren't already at
                if (segments[next * 4] === curX && segments[next * 4 + 1] === curY) {
                    curX = segments[next * 4 + 2];
                    curY = segments[next * 4 + 3];
                } else {
                    curX = segments[next * 4];
                    curY = segments[next * 4 + 1];
                }
            }

            loops.push(CPSelection._removeCollinearVertices(loop));
        }

        return loops;
    }

    /**
     * Remove vertices from the closed loop which lie in the middle of a straight line.
     *
     * @param {number[]} loop - Flat [x0, y0, x1, y1, ...]
     * @returns {number[]}
     * @private
     */
    static _removeCollinearVertices(loop) {
        const
            count = loop.length / 2,
            result = [];

        for (let i = 0; i < count; i++) {
            let
                prev = ((i + count - 1) % count) * 2,
                cur = i * 2,
                next = ((i + 1) % count) * 2;

            let
                collinear = loop[prev] === loop[cur] && loop[cur] === loop[next]
                    || loop[prev + 1] === loop[cur + 1] && loop[cur + 1] === loop[next + 1];

            if (!collinear) {
                result.push(loop[cur], loop[cur + 1]);
            }
        }

        return result;
    }

    /**
     * Take a compact snapshot of this selection, suitable for later restoration with restoreState().
     *
     * @returns {CPSelectionState}
     */
    saveState() {
        return {
            kind: this._kind,
            rect: this._rect.clone(),
            mask: this._kind === KIND_MASK ? this._mask.cloneRect(this._rect) : null
        };
    }

    /**
     * @param {CPSelectionState} state
     */
    restoreState(state) {
        this._kind = state.kind;
        this._rect.set(state.rect);

        if (state.kind === KIND_MASK) {
            this._mask = new CPGreyBmp(this._width, this._height, 8);
            this._mask.copyBitmapRect(state.mask, state.rect.left, state.rect.top, state.mask.getBounds());
        } else {
            this._mask = null;
        }

        this._changed();
    }

    /**
     * Compute a compact record of the difference between two selections, which can be used to convert between them
     * with applyDiff(). Only the selection mask pixels that differ between the two are stored (as an XOR).
     *
     * @param {CPSelection} before
     * @param {CPSelection} after
     * @returns {CPSelectionDiff}
     */
    static createDiff(before, after) {
        let
            diff = {
                beforeKind: before._kind,
                beforeRect: before._rect.clone(),
                afterKind: after._kind,
                afterRect: after._rect.clone(),
                xorRect: new CPRect(0, 0, 0, 0),
                xor: null
            };

        // Rectangles and empty selections are fully described by their kind and rect, so only masks need pixel data
        if (before._kind === KIND_MASK || after._kind === KIND_MASK) {
            let
                region = before._rect.getUnion(after._rect),
                width = region.getWidth(),
                height = region.getHeight(),
                beforeCrop = before.getMaskCrop(region),
                afterCrop = after.getMaskCrop(region),
                xorData = new Uint8Array(width * height),
                left = width, right = -1, top = height, bottom = -1;

            for (let y = 0, i = 0; y < height; y++) {
                for (let x = 0; x < width; x++, i++) {
                    let
                        value = (beforeCrop ? beforeCrop.data[i] : 0) ^ (afterCrop ? afterCrop.data[i] : 0);

                    if (value) {
                        xorData[i] = value;

                        left = Math.min(left, x);
                        right = Math.max(right, x);
                        top = Math.min(top, y);
                        bottom = y;
                    }
                }
            }

            if (right >= 0) {
                let
                    tight = new CPRect(left, top, right + 1, bottom + 1),
                    full = new CPGreyBmp(width, height, 8);

                full.data.set(xorData);

                diff.xor = full.cloneRect(tight);
                diff.xorRect = tight.getTranslated(region.left, region.top);
            }
        }

        return diff;
    }

    /**
     * True if the diff records no change at all.
     *
     * @param {CPSelectionDiff} diff
     * @returns {boolean}
     */
    static diffIsEmpty(diff) {
        return diff.beforeKind === diff.afterKind && diff.beforeRect.equals(diff.afterRect) && diff.xor === null;
    }

    /**
     * @param {CPSelectionDiff} diff
     * @returns {int}
     */
    static getDiffMemorySize(diff) {
        return diff.xor ? diff.xor.data.length : 0;
    }

    /**
     * Convert this selection from one side of the diff to the other.
     *
     * This selection must currently be equal to the "before" selection of the diff (if forwards is true) or the
     * "after" selection (if forwards is false).
     *
     * @param {CPSelectionDiff} diff
     * @param {boolean} forwards - True to convert from "before" to "after", false for the reverse.
     */
    applyDiff(diff, forwards) {
        const
            targetKind = forwards ? diff.afterKind : diff.beforeKind,
            targetRect = forwards ? diff.afterRect : diff.beforeRect;

        if (targetKind === KIND_MASK) {
            // Our current mask pixels XOR the difference gives the target mask
            this._convertToMask();

            if (!this._mask) {
                // We were empty
                this._mask = new CPGreyBmp(this._width, this._height, 8);
            }

            if (diff.xor) {
                const
                    xorData = diff.xor.data,
                    maskData = this._mask.data,
                    r = diff.xorRect;

                for (let y = r.top, i = 0; y < r.bottom; y++) {
                    for (let x = r.left, index = this._mask.offsetOfPixel(x, y); x < r.right; x++, index++, i++) {
                        maskData[index] ^= xorData[i];
                    }
                }
            }
        } else {
            this._mask = null;
        }

        this._kind = targetKind;
        this._rect.set(targetRect);
        this._changed();
    }

    /**
     * @param {CPSelectionState} state
     * @returns {int}
     */
    static getStateMemorySize(state) {
        return state.mask ? state.mask.data.length : 0;
    }

    /**
     * @param {CPSelectionState} a
     * @param {CPSelectionState} b
     * @returns {boolean}
     */
    static statesEqual(a, b) {
        return a.kind === b.kind && a.rect.equals(b.rect) && (a.mask === null ? b.mask === null : b.mask !== null && a.mask.equals(b.mask));
    }

    /**
     * @returns {CPSelection}
     */
    clone() {
        let
            result = new CPSelection(this._width, this._height);

        result.setTo(this);

        return result;
    }

    /**
     * @param {CPSelection} that
     */
    setTo(that) {
        this._kind = that._kind;
        this._rect.set(that._rect);
        this._mask = that._mask ? that._mask.clone() : null;
        this._changed();
    }

    /**
     * @param {CPSelection} that
     * @returns {boolean}
     */
    equals(that) {
        return CPSelection.statesEqual(this.saveState(), that.saveState());
    }

    /**
     * Convert a rectangular selection into a mask so it can be modified pixel-by-pixel.
     *
     * @private
     */
    _convertToMask() {
        if (this._kind === KIND_RECT) {
            this._mask = new CPGreyBmp(this._width, this._height, 8);
            this._mask.clearRect(this._rect, SELECTED_VAL);
            this._kind = KIND_MASK;
        }
    }

    /**
     * After the mask has been modified within the searchRect (and is known to be zero outside of it), shrink our
     * bounds to fit the non-zero pixels, and simplify the representation if possible.
     *
     * @param {CPRect} searchRect
     * @private
     */
    _normalize(searchRect) {
        if (this._kind !== KIND_MASK) {
            this._changed();
            return;
        }

        searchRect = searchRect.clone().clipTo(this.getDocumentBounds());

        let
            data = this._mask.data,
            left = searchRect.right, right = searchRect.left,
            top = searchRect.bottom, bottom = searchRect.top,
            allSelected = true;

        for (let y = searchRect.top; y < searchRect.bottom; y++) {
            for (let x = searchRect.left, index = this._mask.offsetOfPixel(x, y); x < searchRect.right; x++, index++) {
                if (data[index] !== 0) {
                    if (x < left) {
                        left = x;
                    }
                    if (x >= right) {
                        right = x + 1;
                    }
                    if (y < top) {
                        top = y;
                    }
                    bottom = y + 1;
                }
            }
        }

        if (left >= right) {
            this.clearSelection();
            return;
        }

        this._rect.set(new CPRect(left, top, right, bottom));

        // Is this actually a hard-edged rectangle?
        for (let y = top; y < bottom && allSelected; y++) {
            for (let x = left, index = this._mask.offsetOfPixel(x, y); x < right; x++, index++) {
                if (data[index] !== SELECTED_VAL) {
                    allSelected = false;
                    break;
                }
            }
        }

        if (allSelected) {
            this._kind = KIND_RECT;
            this._mask = null;
        }

        this._changed();
    }

    /**
     * @private
     */
    _changed() {
        this._outline = null;
    }

    /**
     * Blur the given shape mask to give it soft edges.
     *
     * @param {CPGreyBmp} shape
     * @param {CPRect} shapeBounds - Area of the shape which is non-zero
     * @param {number} radius - Feather radius in pixels
     * @returns {CPRect} The new bounds of the shape after feathering
     */
    static featherShape(shape, shapeBounds, radius) {
        const
            // Three passes of a box blur approximate a Gaussian blur with sigma of about radius / 2
            BLUR_PASSES = 3,
            boxRadius = Math.max(1, Math.round(radius / 2));

        let
            blurRect = shapeBounds.clone();

        blurRect.grow(boxRadius * BLUR_PASSES, boxRadius * BLUR_PASSES);
        blurRect.clipTo(shape.getBounds());

        for (let i = 0; i < BLUR_PASSES; i++) {
            shape.boxBlur(blurRect, boxRadius, boxRadius);
        }

        return blurRect;
    }

    /**
     * Rasterize the given polygon into the given mask with value 255.
     *
     * @param {{x: number, y: number}[]} points
     * @param {CPGreyBmp} shape - Mask to draw into (assumed to be blank)
     * @param {boolean} [antialias=true] - False to produce a hard-edged mask (only 0 or 255), where pixels at least
     * half-covered by the polygon are selected
     * @returns {CPRect} The bounds of the area that was drawn
     */
    static rasterizePolygon(points, shape, antialias = true) {
        if (points.length < 3) {
            return new CPRect(0, 0, 0, 0);
        }

        let
            bounds = CPRect.createBoundingBox(points).roundContain().clipTo(shape.getBounds());

        if (bounds.isEmpty()) {
            return bounds;
        }

        let
            canvas = createCanvas(bounds.getWidth(), bounds.getHeight()),
            context = canvas.getContext("2d");

        context.fillStyle = "#FFF";
        context.beginPath();
        context.moveTo(points[0].x - bounds.left, points[0].y - bounds.top);
        for (let i = 1; i < points.length; i++) {
            context.lineTo(points[i].x - bounds.left, points[i].y - bounds.top);
        }
        context.closePath();
        context.fill();

        let
            imageData = context.getImageData(0, 0, bounds.getWidth(), bounds.getHeight()),
            srcIndex = CPColorBmp.ALPHA_BYTE_OFFSET;

        if (antialias) {
            for (let y = bounds.top; y < bounds.bottom; y++) {
                for (let x = bounds.left, dstIndex = shape.offsetOfPixel(x, y); x < bounds.right; x++, dstIndex++, srcIndex += CPColorBmp.BYTES_PER_PIXEL) {
                    shape.data[dstIndex] = imageData.data[srcIndex];
                }
            }
        } else {
            for (let y = bounds.top; y < bounds.bottom; y++) {
                for (let x = bounds.left, dstIndex = shape.offsetOfPixel(x, y); x < bounds.right; x++, dstIndex++, srcIndex += CPColorBmp.BYTES_PER_PIXEL) {
                    // Threshold coverage at 50%: alpha >> 7 is 0 or 1
                    shape.data[dstIndex] = (imageData.data[srcIndex] >> 7) * 255;
                }
            }
        }

        return bounds;
    }

    /**
     * Measure how far each pixel of a color image is from matching the pixel at (x, y), for the magic wand. This
     * follows Photoshop's magic wand.
     *
     * When the clicked pixel is visible (alpha > 0), the color distance D is computed from the straight (not
     * premultiplied) RGB values, with d being the per-channel difference (pixel - clicked):
     *
     *     D = max(0, dR, dG, dB) - min(0, dR, dG, dB)
     *
     * i.e. the largest of |dR|, |dG|, |dB| and the pairwise differences between them. Channels that move in the same
     * direction count once, so a brightness change of k (all channels +k) has D = k. Channels that move in opposite
     * directions add up, so shifts in hue or saturation count for more, e.g. red +20 and blue -20 has D = 40. Alpha
     * plays no part, except that fully transparent pixels never match.
     * The mismatch is how far D is past the tolerance.
     *
     * When the clicked pixel is fully transparent, only fully transparent pixels match (whatever the tolerance), and
     * the mismatch of any other pixel is its alpha.
     *
     * @param {CPColorBmp} image
     * @param {int} x
     * @param {int} y
     * @param {int} tolerance - 0-255
     * @returns {Uint8Array} One value per pixel: 0 if the pixel matches, otherwise how far it is past the tolerance
     * (capped at 255)
     */
    static _colorMismatch(image, x, y, tolerance) {
        const
            data = image.data,
            pixelCount = image.width * image.height,
            mismatch = new Uint8Array(pixelCount),
            seedIndex = (y * image.width + x) * CPColorBmp.BYTES_PER_PIXEL,
            seedRed = data[seedIndex + CPColorBmp.RED_BYTE_OFFSET],
            seedGreen = data[seedIndex + CPColorBmp.GREEN_BYTE_OFFSET],
            seedBlue = data[seedIndex + CPColorBmp.BLUE_BYTE_OFFSET];

        if (data[seedIndex + CPColorBmp.ALPHA_BYTE_OFFSET] === 0) {
            for (let i = 0, j = CPColorBmp.ALPHA_BYTE_OFFSET; i < pixelCount; i++, j += CPColorBmp.BYTES_PER_PIXEL) {
                mismatch[i] = data[j];
            }
        } else {
            for (let i = 0, j = 0; i < pixelCount; i++, j += CPColorBmp.BYTES_PER_PIXEL) {
                if (data[j + CPColorBmp.ALPHA_BYTE_OFFSET] === 0) {
                    mismatch[i] = 255;
                } else {
                    let
                        dRed = data[j + CPColorBmp.RED_BYTE_OFFSET] - seedRed,
                        dGreen = data[j + CPColorBmp.GREEN_BYTE_OFFSET] - seedGreen,
                        dBlue = data[j + CPColorBmp.BLUE_BYTE_OFFSET] - seedBlue,
                        excess = Math.max(0, dRed, dGreen, dBlue) - Math.min(0, dRed, dGreen, dBlue) - tolerance;

                    mismatch[i] = excess <= 0 ? 0 : excess > 255 ? 255 : excess;
                }
            }
        }

        return mismatch;
    }

    /**
     * Measure how far each pixel of an 8-bit greyscale image is from matching the pixel at (x, y), for the magic
     * wand: how far the difference between the two values is past the tolerance.
     *
     * @param {CPGreyBmp} image
     * @param {int} x
     * @param {int} y
     * @param {int} tolerance - 0-255
     * @returns {Uint8Array} One value per pixel: 0 if the pixel matches, otherwise how far it is past the tolerance
     */
    static _greyMismatch(image, x, y, tolerance) {
        const
            data = image.data,
            pixelCount = image.width * image.height,
            mismatch = new Uint8Array(pixelCount),
            seed = data[y * image.width + x];

        for (let i = 0; i < pixelCount; i++) {
            let
                excess = Math.abs(data[i] - seed) - tolerance;

            mismatch[i] = excess <= 0 ? 0 : excess;
        }

        return mismatch;
    }

    /**
     * Partially select each unselected pixel which touches (8-way) a fully selected pixel, by how close it came to
     * matching: 255 minus its mismatch. This reproduces Photoshop's anti-aliased magic wand.
     *
     * @param {Uint8Array} shapeData - The hard-edged shape mask, modified in place
     * @param {Uint8Array} mismatch - How far each pixel is past the tolerance (see _colorMismatch())
     * @param {int} width
     * @param {int} height
     * @param {CPRect} bounds - Bounding box of the selected pixels
     * @returns {CPRect} The bounds expanded to include the fringe
     */
    static _addAntialiasFringe(shapeData, mismatch, width, height, bounds) {
        const
            left = Math.max(bounds.left - 1, 0),
            top = Math.max(bounds.top - 1, 0),
            right = Math.min(bounds.right + 1, width),
            bottom = Math.min(bounds.bottom + 1, height);

        for (let y = top; y < bottom; y++) {
            const
                rowStart = y * width,
                // At the image edges, look at the current row/column instead, which is harmless as it's unselected
                rowAbove = y > 0 ? rowStart - width : rowStart,
                rowBelow = y < height - 1 ? rowStart + width : rowStart;

            for (let x = left; x < right; x++) {
                const
                    index = rowStart + x;

                if (shapeData[index] !== 0 || mismatch[index] === 255) {
                    continue;
                }

                const
                    xl = x > 0 ? x - 1 : x,
                    xr = x < width - 1 ? x + 1 : x;

                if (shapeData[rowAbove + xl] === SELECTED_VAL || shapeData[rowAbove + x] === SELECTED_VAL || shapeData[rowAbove + xr] === SELECTED_VAL
                        || shapeData[rowStart + xl] === SELECTED_VAL || shapeData[rowStart + xr] === SELECTED_VAL
                        || shapeData[rowBelow + xl] === SELECTED_VAL || shapeData[rowBelow + x] === SELECTED_VAL || shapeData[rowBelow + xr] === SELECTED_VAL) {
                    /*
                     * A matching pixel can be left unselected in contiguous mode when it only touches the selection
                     * diagonally. Keep it below SELECTED_VAL so it doesn't count as selected for its neighbours.
                     */
                    shapeData[index] = Math.min(255 - mismatch[index], SELECTED_VAL - 1);
                }
            }
        }

        return new CPRect(left, top, right, bottom);
    }

    /**
     * Build a shape mask that selects the pixels of the image which are similar in color to the pixel at the given
     * position, like Photoshop's magic wand (see _colorMismatch() for how colors are compared).
     *
     * @param {(CPColorBmp|CPGreyBmp)} image - The image to sample (an 8-bit CPGreyBmp, or a CPColorBmp)
     * @param {int} x
     * @param {int} y
     * @param {int} tolerance - 0-255, the maximum color distance for a pixel to be selected
     * @param {boolean} contiguous - True to only select pixels connected to the starting pixel, false to select
     * matching pixels anywhere in the image.
     * @param {boolean} [antialias=false] - True to also partially select the unselected pixels touching the
     * selection, according to how close they came to matching. False for a hard edge.
     * @returns {{shape: CPGreyBmp, bounds: CPRect}}
     */
    static createColorRangeShape(image, x, y, tolerance, contiguous, antialias = false) {
        const
            width = image.width,
            height = image.height,
            shape = new CPGreyBmp(width, height, 8),
            shapeData = shape.data;

        if (!image.isInside(x, y)) {
            return {shape, bounds: new CPRect(0, 0, 0, 0)};
        }

        const
            mismatch = image instanceof CPColorBmp ? CPSelection._colorMismatch(image, x, y, tolerance) : CPSelection._greyMismatch(image, x, y, tolerance);

        let
            minX = width, maxX = -1, minY = height, maxY = -1;

        if (contiguous) {
            // Scanline flood fill
            let
                stack = [x, y];

            while (stack.length > 0) {
                let
                    py = stack.pop(),
                    px = stack.pop(),
                    rowStart = py * width;

                if (shapeData[rowStart + px] || mismatch[rowStart + px] !== 0) {
                    continue;
                }

                let
                    left = px, right = px;

                while (left > 0 && !shapeData[rowStart + left - 1] && mismatch[rowStart + left - 1] === 0) {
                    left--;
                }
                while (right < width - 1 && !shapeData[rowStart + right + 1] && mismatch[rowStart + right + 1] === 0) {
                    right++;
                }

                shapeData.fill(SELECTED_VAL, rowStart + left, rowStart + right + 1);

                minX = Math.min(minX, left);
                maxX = Math.max(maxX, right);
                minY = Math.min(minY, py);
                maxY = Math.max(maxY, py);

                // Queue up the start of each matching run in the rows above and below
                for (let ny = py - 1; ny <= py + 1; ny += 2) {
                    if (ny < 0 || ny >= height) {
                        continue;
                    }

                    let
                        nRowStart = ny * width,
                        inRun = false;

                    for (let nx = left; nx <= right; nx++) {
                        let
                            candidate = !shapeData[nRowStart + nx] && mismatch[nRowStart + nx] === 0;

                        if (candidate && !inRun) {
                            stack.push(nx, ny);
                        }
                        inRun = candidate;
                    }
                }
            }
        } else {
            for (let py = 0, index = 0; py < height; py++) {
                for (let px = 0; px < width; px++, index++) {
                    if (mismatch[index] === 0) {
                        shapeData[index] = SELECTED_VAL;

                        minX = Math.min(minX, px);
                        maxX = Math.max(maxX, px);
                        minY = Math.min(minY, py);
                        maxY = py;
                    }
                }
            }
        }

        if (maxX < 0) {
            return {shape, bounds: new CPRect(0, 0, 0, 0)};
        }

        let
            bounds = new CPRect(minX, minY, maxX + 1, maxY + 1);

        if (antialias) {
            bounds = CPSelection._addAntialiasFringe(shapeData, mismatch, width, height, bounds);
        }

        return {shape, bounds};
    }
}

CPSelection.MODE_REPLACE = 0;
CPSelection.MODE_ADD = 1;
CPSelection.MODE_SUBTRACT = 2;
CPSelection.MODE_INTERSECT = 3;
