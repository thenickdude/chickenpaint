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

import $ from "jquery";
import EventEmitter from "wolfy87-eventemitter";
import {_} from "../languages/lang";

/**
 * A simple slider control.
 */
export default function CPSlider(minValue, maxValue, centerMode, expMode) {
    const
        PRECISE_DRAG_SCALE = 4,
        EXP_MODE_FACTOR = 1.5,

        DRAG_MODE_IDLE = 0,
        DRAG_MODE_NORMAL = 1,
        DRAG_MODE_PRECISE = 2,

        element = document.createElement("div"),
        label = document.createElement("span"),
        bar = document.createElement("div"),
        barLabel = document.createElement("span"),

        valueRange = maxValue - minValue;

    let
        dragMode = DRAG_MODE_IDLE,
        dragButton,
        dragPreciseX,
        dragLastX, // Pointer position at the last normal-mode drag update

        shownTitle = null,

        that = this;
    
    this.value = undefined;

    /**
     * Either a string to draw on the slider, or a function(value) which receives the current value of the slider and
     * should return the string to be painted to the slider.
     *
     * @name CPSlider#title
     * @default ""
     */
    this.title = "";
    
    centerMode = centerMode || false;

    /**
     * Show the bar as covering the given span of the slider.
     *
     * @param {number} left - Left edge as a percentage of the slider's width
     * @param {number} width - Width as a percentage of the slider's width
     */
    function setBarSpan(left, width) {
        if (width > 0) {
            bar.style.display = "";
            bar.style.left = left + "%";
            bar.style.width = width + "%";

            /* The bar clips the white copy of the label to its own box. Lay that label out over the whole slider so it
             * lines up with the black one behind it. Its percentages are relative to the bar, so scale them up.
             */
            barLabel.style.left = (-left / width * 100) + "%";
            barLabel.style.width = (100 / width * 100) + "%";
        } else {
            bar.style.display = "none";
        }
    }

    function paint() {
        let
            title = typeof that.title === "string" ? _(that.title) : that.title(that.value),
            proportion = (that.value - minValue) / valueRange;

        if (title !== shownTitle) {
            label.textContent = title;
            barLabel.textContent = title;
            shownTitle = title;
        }

        if (centerMode) {
            if (proportion >= 0.5) {
                setBarSpan(50, (proportion - 0.5) * 100);
            } else {
                setBarSpan(proportion * 100, (0.5 - proportion) * 100);
            }
        } else {
            if (expMode) {
                proportion = Math.pow(proportion, 1 / EXP_MODE_FACTOR);
            }

            setBarSpan(0, proportion * 100);
        }
    }

    function mouseSelect(e) {
        let
            width = $(element).width(),
            left = $(element).offset().left,

            proportion = (e.pageX - left) / width;

        if (expMode) {
            // Give the user finer control over the low values
            proportion = Math.pow(Math.max(proportion, 0.0), EXP_MODE_FACTOR);
        }

        that.setValue(proportion * valueRange + minValue);
    }
        
    function pointerDragged(e) {
        if (dragMode === DRAG_MODE_NORMAL) {
            if (e.altKey) {
                /* Alt was pressed during the drag, so switch to precise mode for the rest of it. Count this move's
                 * distance as precise already, measured from the last position we handled.
                 */
                dragMode = DRAG_MODE_PRECISE;
                dragPreciseX = dragLastX;
            } else {
                dragLastX = e.pageX;
                mouseSelect(e);
            }
        }

        if (dragMode === DRAG_MODE_PRECISE) {
            let
                diff = (e.pageX - dragPreciseX) / PRECISE_DRAG_SCALE;

            if (diff !== 0) {
                let
                    unrounded = that.value + diff,
                    rounded = unrounded | 0;

                that.setValue(rounded);

                /* Tweak the "old mouseX" position such that the fractional part of the value we were unable to set
                 * will be accumulated
                 */
                dragPreciseX = e.pageX - (unrounded - rounded) * PRECISE_DRAG_SCALE;
            }
        }
    }

    function pointerUp(e) {
        // Only releasing the button that started the drag ends it
        if (dragMode !== DRAG_MODE_IDLE && e.button === dragButton) {
            endDrag(e);
        }
    }

    function endDrag(e) {
        dragMode = DRAG_MODE_IDLE;
        element.removeEventListener("pointermove", pointerDragged);

        if (element.hasPointerCapture(e.pointerId)) {
            element.releasePointerCapture(e.pointerId);
        }
    }

    /* If the button is released outside the browser window we may never receive a pointerup, but we do get
     * lostpointercapture, so end the drag there.
     */
    function lostPointerCapture(e) {
        if (dragMode !== DRAG_MODE_IDLE) {
            endDrag(e);
        }
    }
    
    this.setValue = function(_value) {
        _value = ~~Math.max(minValue, Math.min(maxValue, _value));
        
        if (this.value != _value) {
            this.value = _value;

            // The event listeners might like to update our title property at this point to reflect the new value
            this.emitEvent('valueChange', [this.value]);

            paint();
        }
    };

    /**
     * Get the DOM element for the slider component.
     */
    this.getElement = function() {
        return element;
    };
    
    element.addEventListener("pointerdown", function(e) {
        if (dragMode === DRAG_MODE_IDLE) {
            /* Right-dragging is the precise mode, but browsers end a right-button pointer capture as soon as the
             * pointer leaves the window, so Alt + left-drag does it too.
             */
            if (e.button === 2 || e.button === 0 && e.altKey) {
                dragMode = DRAG_MODE_PRECISE;
                dragPreciseX = e.pageX;
            } else if (e.button === 0) {
                dragMode = DRAG_MODE_NORMAL;
                dragLastX = e.pageX;
                mouseSelect(e);
            } else {
                return;
            }

            dragButton = e.button;

            element.setPointerCapture(e.pointerId);
            element.addEventListener("pointermove", pointerDragged);
        }
    });

    element.addEventListener("pointerup", pointerUp);
    element.addEventListener("lostpointercapture", lostPointerCapture);
    element.addEventListener("pointercancel", lostPointerCapture);

    element.addEventListener("contextmenu", function(e) {
        e.preventDefault();
    });

    // For pointer events polyfills, which can't read the CSS touch-action property
    element.setAttribute("touch-action", "none");
    element.className = "chickenpaint-slider";
    label.className = "chickenpaint-slider-label";
    bar.className = "chickenpaint-slider-bar";
    barLabel.className = "chickenpaint-slider-label";

    bar.style.display = "none";
    bar.appendChild(barLabel);

    element.appendChild(label);
    element.appendChild(bar);
}

CPSlider.prototype = Object.create(EventEmitter.prototype);
CPSlider.prototype.constructor = CPSlider;
