/*
 * Inspect the machine code V8's TurboFan generates for blend kernels in CPBlend.js and/or CPBlendNew.js.
 *
 * For each kernel it runs the function hot in a child process with --print-opt-code, finds the innermost per-pixel
 * loop in the optimised code, and reports what's inside it: instruction count, speculation checks (branches to
 * deoptimisation exits, grouped by reason), floating-point instructions, and calls. The full disassembly is saved
 * so you can read the loop yourself.
 *
 * Usage (use a recent Node so its V8 is close to the one in shipping Chrome; Node >= 22.15 is needed to stub out
 * the native "canvas" module, which these kernels don't use):
 *
 *   node test/blending/new/inspect-kernels.js [--module old|new|both] [--filter regex] [--all] [--show-loop]
 *                                             [--out junk/kernel-asm]
 *
 *   --all        inspect every kernel, not just the representative ones
 *   --show-loop  print each kernel's inner loop, with the reason for each speculation check annotated
 *
 * By default it inspects two representative kernels per blend mode (onto an opaque fusion with layer alpha < 100,
 * and onto a transparent fusion, masked, with layer alpha < 100) from both modules.
 *
 * The machine code is for whatever CPU you run it on (arm64 or x64); the counts of checks are comparable between
 * kernels on the same machine.
 *
 * Beware that V8 unrolls loops whose bodies are small enough, so a loop can grow while the work per pixel shrinks.
 * The "stores" column (pixel stores in the loop) makes this visible: compare it against the kernel's stores per pixel.
 */

import {spawnSync} from "child_process";
import {fileURLToPath, pathToFileURL} from "url";
import fs from "fs";
import path from "path";
import {installCanvasStub} from "../../lib/installCanvasStub.js";

const
	THIS_FILE = fileURLToPath(import.meta.url),
	REPO_ROOT = path.resolve(path.dirname(THIS_FILE), "../../.."),
	MODULE_FILES = {
		old: path.join(REPO_ROOT, "js/engine/CPBlend.js"),
		new: path.join(REPO_ROOT, "js/engine/CPBlendNew.js")
	},
	IMAGE_WIDTH = 900,
	IMAGE_HEIGHT = 600;

// ---------------------------------------------------------------------------------------------------------------------
// Child process: run one kernel hot so V8 optimises it (V8 prints the code to stdout)

async function runChild(moduleKey, name) {
	const
		{default: CPBlendModule} = await import(pathToFileURL(MODULE_FILES[moduleKey]).href),
		{describeBlendFunction, BlendFunctionInputs} = await import(pathToFileURL(path.join(REPO_ROOT, "test/lib/BlendFunctionCases.js")).href),
		{default: CPRect} = await import(pathToFileURL(path.join(REPO_ROOT, "js/util/CPRect.js")).href),

		description = describeBlendFunction(name),
		inputs = new BlendFunctionInputs(description, IMAGE_WIDTH, IMAGE_HEIGHT).fill("noise", 1234),
		layerAlpha = description.opaqueLayer ? 100 : 37,
		fullRect = new CPRect(0, 0, IMAGE_WIDTH, IMAGE_HEIGHT),
		patchRect = new CPRect(437, 251, 437 + 32, 251 + 32);

	// Full-image calls get the loop optimised via on-stack replacement, then many small calls get the whole
	// function optimised normally. We report the last code object V8 produces.
	for (let i = 0; i < 30; i++) {
		inputs.call(CPBlendModule[name], layerAlpha, fullRect);
	}
	for (let i = 0; i < 5000; i++) {
		inputs.call(CPBlendModule[name], layerAlpha, patchRect);
	}
}

// ---------------------------------------------------------------------------------------------------------------------
// Parsing V8's disassembly

const
	INSTRUCTION = /^0x([0-9a-f]+)\s+[0-9a-f]+\s+[0-9a-f]{8}\s+([a-z][\w.]*)\s*(.*)$/,
	BRANCH_TARGET = /\(addr 0x([0-9a-f]+)\)/,
	BRANCHES = /^(b|b\.\w+|cbz|cbnz|tbz|tbnz|jmp|j\w+)$/,
	FLOAT = /^(f\w+|scvtf|ucvtf|cvt\w+|\w+sd|\w+ss)$/,
	CALLS = /^(bl|blr|call)$/,
	// Pixel accesses: byte loads/stores, or 32-bit ones at a register-indexed address (not stack spills)
	isPixelLoad = i => /^(ldrb|ldurb|movzxb\w*)$/.test(i.mnemonic) || i.mnemonic === "ldr" && /^w\d+, \[x\d+, x\d+/.test(i.operands),
	isPixelStore = i => /^(strb|sturb|movb)$/.test(i.mnemonic) || i.mnemonic === "str" && /^w\d+, \[x\d+, x\d+/.test(i.operands)

/**
 * Split V8's --print-opt-code output into code objects.
 *
 * @returns {{name: string, kind: string, size: int, instructions: Object[], deoptReasons: Map<string,string>}[]}
 */
function parseCodeObjects(output) {
	const objects = [];
	let current = null, last = null;

	for (let line of output.split("\n")) {
		if (line.startsWith("--- Optimized code ---")) {
			current = {name: "", kind: "", size: 0, instructions: [], deoptReasons: new Map()};
			objects.push(current);
			continue;
		}
		if (!current) {
			continue;
		}
		let match;
		if ((match = line.match(/^name = (.*)$/))) {
			current.name = match[1];
		} else if ((match = line.match(/^kind = (.*)$/))) {
			current.kind = match[1];
		} else if ((match = line.match(/^Instructions \(size = (\d+)\)/))) {
			current.size = +match[1];
		} else if ((match = line.match(INSTRUCTION))) {
			last = {address: BigInt("0x" + match[1]), mnemonic: match[2], operands: match[3]};
			current.instructions.push(last);
		} else if (last && (match = line.match(/;; debug: deopt reason '(.*)'/))) {
			current.deoptReasons.set(last.address.toString(), match[1]);
		}
	}

	return objects;
}

function branchTarget(instruction) {
	const match = instruction.operands.match(BRANCH_TARGET);
	return match ? BigInt("0x" + match[1]) : null;
}

/**
 * Split the instructions into basic blocks and connect them into a control-flow graph.
 *
 * Calls to deoptimisation exits don't return, and neither do indirect jumps/returns, so those end a block with no
 * successors.
 */
function buildControlFlowGraph(code) {
	const
		{instructions} = code,
		indexOfAddress = new Map(instructions.map((instruction, index) => [instruction.address.toString(), index])),
		isDeoptCall = instruction => CALLS.test(instruction.mnemonic)
			&& code.deoptReasons.has(String(branchTarget(instruction))),
		endsBlock = instruction => BRANCHES.test(instruction.mnemonic) || isDeoptCall(instruction)
			|| /^(br|ret)$/.test(instruction.mnemonic),
		leaders = new Set([0]);

	instructions.forEach((instruction, index) => {
		const target = branchTarget(instruction);

		if (BRANCHES.test(instruction.mnemonic) && target !== null && indexOfAddress.has(target.toString())) {
			leaders.add(indexOfAddress.get(target.toString()));
		}
		if (endsBlock(instruction) && index + 1 < instructions.length) {
			leaders.add(index + 1);
		}
	});

	const
		starts = [...leaders].sort((a, b) => a - b),
		blockOfInstruction = new Array(instructions.length),
		blocks = starts.map((start, i) => {
			const end = i + 1 < starts.length ? starts[i + 1] : instructions.length;
			for (let j = start; j < end; j++) {
				blockOfInstruction[j] = i;
			}
			return {start, end, successors: []};
		});

	for (let block of blocks) {
		const
			last = instructions[block.end - 1],
			target = branchTarget(last),
			targetIndex = target !== null ? indexOfAddress.get(target.toString()) : undefined,
			unconditional = /^(b|jmp)$/.test(last.mnemonic);

		if (BRANCHES.test(last.mnemonic) && targetIndex !== undefined) {
			block.successors.push(blockOfInstruction[targetIndex]);
		}
		if (!isDeoptCall(last) && !unconditional && !/^(br|ret)$/.test(last.mnemonic)
				&& block.end < instructions.length) {
			block.successors.push(blockOfInstruction[block.end]);
		}
	}

	return blocks;
}

/**
 * Find the innermost loop that loads and stores pixels: the smallest natural loop (the blocks that can reach a back
 * edge's source without passing through its header, where the header dominates the source) containing both a byte
 * load and a store. Out-of-line blocks, which TurboFan places after the loop and which jump back into the middle of
 * it, are correctly counted as part of the loop.
 */
function findInnerLoop(code) {
	const
		blocks = buildControlFlowGraph(code),
		predecessors = blocks.map(() => []);

	blocks.forEach((block, i) => block.successors.forEach(s => predecessors[s].push(i)));

	// Blocks we can't reach from the entry (e.g. entered through an indirect jump) must not take part in the
	// dominator calculation, or they'd wrongly empty their successors' dominator sets
	const reachable = new Set([0]), stack = [0];

	while (stack.length) {
		for (let s of blocks[stack.pop()].successors) {
			if (!reachable.has(s)) {
				reachable.add(s);
				stack.push(s);
			}
		}
	}

	// Iterative dominator sets (block counts are small)
	const all = blocks.map((_, i) => i);
	let dominators = blocks.map((_, i) => i === 0 ? new Set([0]) : new Set(all));
	let changed = true;

	while (changed) {
		changed = false;
		for (let i = 1; i < blocks.length; i++) {
			if (!reachable.has(i)) {
				continue;
			}
			const preds = predecessors[i].filter(p => reachable.has(p));
			let next = preds.length ? new Set([...dominators[preds[0]]].filter(d => preds.every(p => dominators[p].has(d)))) : new Set();
			next.add(i);
			if (next.size !== dominators[i].size) {
				dominators[i] = next;
				changed = true;
			}
		}
	}

	// Natural loops, merging back edges which share a header
	const loops = new Map();

	blocks.forEach((block, source) => {
		for (let header of block.successors) {
			if (reachable.has(source) && dominators[source].has(header)) {
				const body = loops.get(header) || new Set([header]);
				const stack = [source];
				while (stack.length) {
					const b = stack.pop();
					if (!body.has(b)) {
						body.add(b);
						stack.push(...predecessors[b]);
					}
				}
				loops.set(header, body);
			}
		}
	});

	let best = null;

	for (let body of loops.values()) {
		const instructions = [...body].sort((a, b) => a - b)
			.flatMap(b => code.instructions.slice(blocks[b].start, blocks[b].end));

		if (instructions.some(isPixelLoad) && instructions.some(isPixelStore)
				&& (!best || instructions.length < best.length)) {
			best = instructions;
		}
	}

	return best;
}

function summariseLoop(code, loop) {
	const checks = {};
	let floats = 0, calls = 0;

	for (let instruction of loop) {
		const target = branchTarget(instruction);

		if (BRANCHES.test(instruction.mnemonic) && target !== null) {
			const reason = code.deoptReasons.get(target.toString());
			if (reason) {
				checks[reason] = (checks[reason] || 0) + 1;
			}
		}
		if (FLOAT.test(instruction.mnemonic)) {
			floats++;
		}
		if (CALLS.test(instruction.mnemonic) && !code.deoptReasons.has(String(target))) {
			calls++;
		}
	}

	return {
		listing: loop.map(i => {
			const
				target = branchTarget(i),
				reason = target !== null && code.deoptReasons.get(target.toString()),
				backEdge = target !== null && target < i.address ? `  <- loop back to 0x${target.toString(16)}` : "";

			return `  0x${i.address.toString(16)}  ${i.mnemonic.padEnd(7)} ${i.operands.replace(/\s*\(addr 0x[0-9a-f]+\)/, "").padEnd(32)}`
				+ (reason ? `  ; check: ${reason}` : backEdge);
		}).join("\n"),
		instructions: loop.length, stores: loop.filter(isPixelStore).length, checks, totalChecks: Object.values(checks).reduce((a, b) => a + b, 0), floats, calls};
}

// ---------------------------------------------------------------------------------------------------------------------
// Parent process

function representativeKernels(names) {
	// Two per blend mode, plus the special-purpose functions
	return names.filter(name =>
		/OntoOpaqueFusionWithTransparentLayer$|OntoTransparentFusionWithTransparentLayerMasked$/.test(name)
		|| /^replace\w*OntoFusionWithTransparentLayerMasked$|^upgradeMultiplyOfTransparentLayer$|AtPosition$/.test(name)
	);
}

function parseArgs(argv) {
	const options = {module: "both", filter: null, out: path.join(REPO_ROOT, "junk/kernel-asm"), all: false, showLoop: false};
	for (let i = 0; i < argv.length; i++) {
		const key = argv[i].replace(/^--/, "");
		if (key === "all") {
			options.all = true;
		} else if (key === "show-loop") {
			options.showLoop = true;
		} else {
			options[key] = argv[++i];
		}
	}
	return options;
}

function inspect(moduleKey, name, outDir) {
	const
		child = spawnSync(process.execPath, [
			"--print-opt-code", "--code-comments", `--print-opt-code-filter=CPBlend.${name}`,
			THIS_FILE, "--child", moduleKey, name
		], {encoding: "utf8", maxBuffer: 256 * 1024 * 1024}),
		output = child.stdout;

	if (child.status !== 0) {
		throw new Error(`Inspecting ${moduleKey} ${name} failed:\n${child.stderr}`);
	}

	fs.mkdirSync(outDir, {recursive: true});
	const asmFile = path.join(outDir, `${moduleKey}-${name}.asm`);
	fs.writeFileSync(asmFile, output);

	const code = parseCodeObjects(output).filter(c => c.kind === "TURBOFAN_JS" || c.kind === "TURBOFAN").pop();

	if (!code) {
		return {moduleKey, name, asmFile, error: "never optimised by TurboFan"};
	}

	const loop = findInnerLoop(code);

	return {
		moduleKey, name, asmFile, codeSize: code.size,
		loopStart: loop ? "0x" + loop[0].address.toString(16) : null,
		...(loop ? summariseLoop(code, loop) : {error: "no inner loop found"})
	};
}

async function main() {
	await installCanvasStub("inspect-kernels");

	if (process.argv[2] === "--child") {
		return runChild(process.argv[3], process.argv[4]);
	}

	const
		options = parseArgs(process.argv.slice(2)),
		{generatedBlendFunctionNames} = await import(pathToFileURL(path.join(REPO_ROOT, "test/lib/BlendFunctionCases.js")).href);

	let names = [...fs.readFileSync(MODULE_FILES.old, "utf8").matchAll(/^CPBlend\.(\w+) = function/gm)].map(m => m[1]);
	names = generatedBlendFunctionNames(Object.fromEntries(names.map(n => [n, () => {}])));

	if (!options.all) {
		names = representativeKernels(names);
	}
	if (options.filter) {
		names = names.filter(name => new RegExp(options.filter).test(name));
	}

	const modules = options.module === "both" ? ["old", "new"] : [options.module];

	console.log(`Node ${process.version}, V8 ${process.versions.v8}, ${process.arch}. Disassembly saved to ${path.relative(process.cwd(), options.out)}/\n`);
	console.log("kernel".padEnd(58) + "module".padEnd(8) + "code B".padStart(7) + "loop ins".padStart(9) + "stores".padStart(7)
		+ "checks".padStart(7) + "float".padStart(6) + "calls".padStart(6) + "   checks in inner loop by reason");

	const results = [];

	for (let name of names) {
		for (let moduleKey of modules) {
			const r = inspect(moduleKey, name, options.out);
			results.push(r);

			if (r.error) {
				console.log(name.padEnd(58) + moduleKey.padEnd(8) + "  " + r.error);
			} else {
				console.log(name.padEnd(58) + moduleKey.padEnd(8) + String(r.codeSize).padStart(7)
					+ String(r.instructions).padStart(9) + String(r.stores).padStart(7) + String(r.totalChecks).padStart(7) + String(r.floats).padStart(6)
					+ String(r.calls).padStart(6) + "   "
					+ Object.entries(r.checks).sort((a, b) => b[1] - a[1]).map(([reason, n]) => `${reason}:${n}`).join(" "));
				if (options.showLoop) {
					console.log(r.listing + "\n");
				}
			}
		}
	}

	return results;
}

main().catch(e => {
	console.error(e);
	process.exit(1);
});
