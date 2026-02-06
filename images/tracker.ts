// using the canvas ideas on the tracker project
// present the project problem and researcher using the canvas to facilitate data entry from 
//
// Import the `canvas` base class.
// `canvas` is responsible for laying out and managing tabular data
// on the tracker web page.
import { canvas } from "../../../outlook/v/zone/zone.js";
//
// The `tracker` class represents the tracker page logic.
// It extends `canvas` so it automatically gets table rendering,
// layout, and data-handling behavior. 
export class tracker extends canvas {
    //
    constructor() {
        //
        // Define the default sorting priority for the tracker.
        const pnames: Array<string> = [
            'researcher', 'project', 'internship', 'problem']
        //
        //Search across databases
        super('tracker1', undefined, undefined, pnames);
    }

}
