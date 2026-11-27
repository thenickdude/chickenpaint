/*
 * Benchmark every generated blend function in CPBlend.js against its counterpart in CPBlendNew.js (generated from
 * the proposed revision of codegenerator/BlendGenerator.js), checking along the way that their results are identical.
 *
 * Node:    node test/blending/new/benchmark.js [--scenarios full,patch] [--datasets noise,painting]
 *                                              [--samples 15] [--warmup 20] [--warmupMs 100] [--filter normalOnto]
 * Browser: serve the repo root (npm start) and open /test/blending/new/index.html (same options as URL parameters,
 *          e.g. ?scenarios=patch&filter=normalOnto). Browser numbers are the ones that matter, since that's where the
 *          kernels run.
 *
 * Scenarios (both on a 900x600 image):
 *   full  - the blend rect covers the whole image
 *   patch - a 32x32 rect offset within the image, like a brush dab
 *
 * Beware that the patch scenario blends the same 1024 pixels over and over, so the CPU's branch predictor partly
 * learns them. With the "noise" dataset (unpredictable branches) this makes patch timings per pixel optimistic
 * compared to real use. That affects CPBlend and CPBlendNew alike, so their ratio is still meaningful.
 *
 * Each function is called at least `warmup` times, and for at least `warmupMs`, before timing (results discarded)
 * so that V8 has optimised it; the time limit matters for the patch scenario, where each call is tiny. Then the
 * median of `samples` samples is reported, each sample repeating the call for at least MIN_SAMPLE_MS since browsers
 * coarsen performance.now(). The old and new functions are separate function objects, so they collect their own
 * type feedback.
 *
 * Correctness checking lives in test/CPBlendNew.js and test/CPBlendNewLong.js (both run by npm test).
 */

import CPBlend from "../../../js/engine/CPBlend.js";
import CPBlendNew from "../../../js/engine/CPBlendNew.js";
import CPRect from "../../../js/util/CPRect.js";
import {
	generatedBlendFunctionNames, describeBlendFunction, BlendFunctionInputs, assertSameBytes
} from "../../lib/BlendFunctionCases.js";

// Used for functions which take a layer alpha < 100
const TRANSPARENT_LAYER_ALPHA = 37;

const
	IMAGE_WIDTH = 900,
	IMAGE_HEIGHT = 600,

	SCENARIOS = {
		full: {
			description: `full-image blend, ${IMAGE_WIDTH}x${IMAGE_HEIGHT}`,
			rect: new CPRect(0, 0, IMAGE_WIDTH, IMAGE_HEIGHT)
		},
		patch: {
			description: `32x32 patch at (437, 251) within ${IMAGE_WIDTH}x${IMAGE_HEIGHT}`,
			rect: new CPRect(437, 251, 437 + 32, 251 + 32)
		}
	};

function median(values) {
	const sorted = values.slice().sort((a, b) => a - b);
	return sorted[sorted.length >> 1];
}

function geometricMean(values) {
	return Math.exp(values.reduce((sum, v) => sum + Math.log(v), 0) / values.length);
}

// Browsers coarsen performance.now() (Chrome: 0.1ms unless cross-origin isolated), so each timed sample repeats the
// call until it has run for at least this long
const MIN_SAMPLE_MS = 5;

/**
 * Time repeated calls of one blend function, returning the median time per call in ms.
 */
function timeFunction(blendFunction, inputs, layerAlpha, rect, warmup, warmupMs, samples) {
	inputs.reset();

	// Repeated blending changes the fusion contents, but not the amount of work per pixel. We don't reset between
	// calls since that would be timed too (or would perturb the caches).
	const warmupStart = performance.now();
	let warmupCalls = 0;

	while (warmupCalls < warmup || performance.now() - warmupStart < warmupMs) {
		inputs.call(blendFunction, layerAlpha, rect);
		warmupCalls++;
	}

	const
		// The average over the warmup is good enough to pick a repeat count
		estimatedMs = Math.max((performance.now() - warmupStart) / warmupCalls, 0.0001),
		repeats = Math.max(1, Math.ceil(MIN_SAMPLE_MS / estimatedMs)),
		times = [];

	for (let i = 0; i < samples; i++) {
		const start = performance.now();
		for (let j = 0; j < repeats; j++) {
			inputs.call(blendFunction, layerAlpha, rect);
		}
		times.push((performance.now() - start) / repeats);
	}

	return median(times);
}

/**
 * @param {Object} options
 * @param {string[]} options.scenarios - Any of "full", "patch"
 * @param {string[]} options.datasets - Any of "noise", "painting", "edgeCases"
 * @param {int} options.samples - Timed samples per function
 * @param {int} options.warmup - Minimum discarded calls per function before timing
 * @param {number} options.warmupMs - Minimum time spent on discarded calls per function before timing
 * @param {?string} options.filter - Only benchmark functions whose name matches this regular expression
 * @param {function(string)} log
 * @returns {Promise<Object[]>}
 */
export async function runBenchmark({
	scenarios = ["full", "patch"], datasets = ["noise", "painting"], samples = 15, warmup = 20, warmupMs = 100,
	filter = null
} = {}, log = console.log) {
	const
		filterRegex = filter ? new RegExp(filter) : null,
		names = generatedBlendFunctionNames(CPBlend).filter(name => !filterRegex || filterRegex.test(name)),
		newNames = new Set(generatedBlendFunctionNames(CPBlendNew)),
		results = [],
		yieldToUI = () => new Promise(resolve => setTimeout(resolve, 0)),
		nameWidth = Math.max(...names.map(n => n.length)) + 2;

	for (let name of names) {
		if (!newNames.has(name)) {
			throw new Error(`CPBlendNew is missing ${name}`);
		}
	}
	for (let scenario of scenarios) {
		if (!SCENARIOS[scenario]) {
			throw new Error(`Unknown scenario "${scenario}", expected one of: ${Object.keys(SCENARIOS).join(", ")}`);
		}
	}

	log(`${names.length} blend functions, warmup >= ${warmup} calls and >= ${warmupMs} ms, median of ${samples} samples `
		+ `(each repeating the call for >= ${MIN_SAMPLE_MS} ms), layerAlpha ${TRANSPARENT_LAYER_ALPHA} for transparent-layer functions\n`);

	for (let scenario of scenarios) {
		const rect = SCENARIOS[scenario].rect;

		for (let dataset of datasets) {
			log(`=== Scenario: ${scenario} (${SCENARIOS[scenario].description}), dataset: ${dataset}`);
			log("function".padEnd(nameWidth) + "CPBlend µs".padStart(12) + "CPBlendNew µs".padStart(15) + "speedup".padStart(10));

			for (let name of names) {
				const
					description = describeBlendFunction(name),
					oldInputs = new BlendFunctionInputs(description, IMAGE_WIDTH, IMAGE_HEIGHT).fill(dataset, 4321),
					newInputs = new BlendFunctionInputs(description, IMAGE_WIDTH, IMAGE_HEIGHT).fill(dataset, 4321),
					layerAlpha = description.opaqueLayer ? 100 : TRANSPARENT_LAYER_ALPHA;

				// Quick check that the outputs agree before we bother timing them
				oldInputs.call(CPBlend[name], layerAlpha, rect);
				newInputs.call(CPBlendNew[name], layerAlpha, rect);

				assertSameBytes(`${name} (${scenario}, ${dataset}) fusion`, oldInputs.fusion.data, newInputs.fusion.data);
				assertSameBytes(`${name} (${scenario}, ${dataset}) layer`, oldInputs.layer.data, newInputs.layer.data);

				const
					oldMs = timeFunction(CPBlend[name], oldInputs, layerAlpha, rect, warmup, warmupMs, samples),
					newMs = timeFunction(CPBlendNew[name], newInputs, layerAlpha, rect, warmup, warmupMs, samples),
					result = {
						scenario, dataset, name, mode: name.replace(/(Onto|Of|Fuse).*/, "").replace(/^_/, ""),
						oldMs, newMs, speedup: oldMs / newMs
					};

				results.push(result);

				log(name.padEnd(nameWidth) + (oldMs * 1000).toFixed(1).padStart(12) + (newMs * 1000).toFixed(1).padStart(15)
					+ (result.speedup.toFixed(2) + "x").padStart(10));

				await yieldToUI();
			}

			log("");
		}
	}

	// Summarise by blend mode for each scenario, across all variants and datasets
	const modes = [...new Set(results.map(r => r.mode))];

	log("=== Summary by blend mode (geometric mean speedup across variants and datasets)");
	log("mode".padEnd(nameWidth) + scenarios.map(s => s.padStart(10)).join("") + "    (min-max per scenario)");
	for (let mode of modes) {
		const perScenario = scenarios.map(scenario => results.filter(r => r.mode === mode && r.scenario === scenario).map(r => r.speedup));
		log(mode.padEnd(nameWidth)
			+ perScenario.map(speedups => (geometricMean(speedups).toFixed(2) + "x").padStart(10)).join("")
			+ "    " + perScenario.map((speedups, i) => `${scenarios[i]} ${Math.min(...speedups).toFixed(2)}-${Math.max(...speedups).toFixed(2)}x`).join(", "));
	}
	log("");
	log("(speedup = CPBlend time / CPBlendNew time, >1 means CPBlendNew is faster. Functions which BlendGenerator emits"
		+ " identically in both files should come out near 1.00x; their spread shows the measurement noise.)");

	return results;
}

function parseOptions(get) {
	const
		number = key => get(key) ? Number(get(key)) : undefined,
		options = {
			samples: number("samples"), warmup: number("warmup"), warmupMs: number("warmupMs"), filter: get("filter") || null
		};

	for (let listOption of ["scenarios", "datasets"]) {
		if (get(listOption)) {
			options[listOption] = get(listOption).split(",");
		}
	}
	for (let key of Object.keys(options)) {
		if (options[key] === undefined) {
			delete options[key];
		}
	}
	return options;
}

export function parseBrowserOptions(search) {
	const params = new URLSearchParams(search);
	return parseOptions(key => params.get(key));
}

// Run directly under Node
if (typeof process !== "undefined" && process.argv && /blending[\/\\]new[\/\\]benchmark\.js$/.test(process.argv[1] || "")) {
	const args = process.argv.slice(2);

	console.log(`Node ${process.version}, V8 ${process.versions.v8}`);
	runBenchmark(parseOptions(key => {
		const i = args.indexOf("--" + key);
		return i !== -1 ? args[i + 1] : null;
	}));
}
