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

/**
 * Should a keyboard event be left alone by our image-editing shortcuts because a modal dialog is open? While a dialog
 * is up, keys like Tab, Enter and Space belong to the dialog's own controls.
 *
 * @param {KeyboardEvent} event
 * @returns {boolean}
 */
export function isKeyEventForModalDialog(event) {
    const
        target = event.target || event.srcElement;

    return !!(target && target.closest && target.closest(".modal")) || document.querySelector(".modal.show") !== null;
}
