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
 * Support for Wacom's legacy NPAPI plugin integration
 */
export default class CPWacomTablet {

    penAPI = null;
    pluginObject;

    constructor() {
    }

    /**
     * Is the pen currently interacting with the tablet surface?
     */
    isPen() {
        let
            pointerType;

        if (this.penAPI) {
            pointerType = this.penAPI.pointerType;

            return pointerType == 1 /* Pen */ || pointerType == 3 /* Eraser */;
        }

        return false;
    };

    getPressure() {
        if (this.penAPI) {
            return this.penAPI.pressure;
        }

        return 1.0;
    }

    isTabletPresent() {
        return !!this.penAPI;
    }

    /**
     * Call after the document body is ready (needs DOM to be ready for loading the Wacom plugin).
     */
    detectTablet() {
        // Chrome has dropped NPAPI support, so the Wacom plugin cannot be installed
        if (/Chrome/i.test(navigator.userAgent) && !/OPR/.test(navigator.userAgent)) {
            // Prevent an ugly "this page has tried to load a plugin which is not supported" error message
            console.log("Not attempting to load Wacom tablet plugin, since this is Chrome");
            return;
        }

        console.log("Attempting to load Wacom tablet support...");

        this.pluginObject = document.createElement("object");

        if ("classid" in this.pluginObject) { // IE
            this.pluginObject.classid = "CLSID:092dfa86-5807-5a94-bf3b-5a53ba9e5308";
        } else {
            let
                param = document.createElement("param");

            param.name = "onload";
            param.value = "onWacomPluginLoaded";

            this.pluginObject.appendChild(param);

            this.pluginObject.type = "application/x-wacomtabletplugin";
        }

        this.pluginObject.style.position = "absolute";
        this.pluginObject.style.visibility = "hidden";
        this.pluginObject.onload = "onWacomPluginLoaded";

        window.onWacomPluginLoaded = () => {
            console.log("Wacom tablet support loaded!");

            this.penAPI = this.pluginObject.penAPI;
        };

        document.body.appendChild(this.pluginObject);

        setTimeout(() => {
            if (!this.isTabletPresent()) {
                console.log("Looks like the Wacom plugin isn't installed, or failed to load.");
            }
        }, 5000);
    }

    static getRef() {
        if (!CPWacomTablet.instance) {
            CPWacomTablet.instance = new CPWacomTablet();
        }
        return CPWacomTablet.instance;
    }
}
