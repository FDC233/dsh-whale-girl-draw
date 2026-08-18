import { defineTool } from "@deepseek-ai/dsh-tools";
import { createReadStream } from "node:fs";
import { mkdir, writeFile, stat } from "node:fs/promises";
import { join, resolve, isAbsolute, normalize } from "node:path";

/**
 * 鲸鱼娘画图（dsh-whale-girl-draw）
 *
 * 把免费的 Pollinations 文生图服务接进 DeepSeek Harness：
 * 免注册、免 key、免人机验证，输入 prompt 直接出图。
 *
 * - 模型侧：`whale_draw` 工具（prompt / model / count / save_path / width / height）
 * - 用户侧：设置页「鲸鱼娘画图」面板（选模型、选张数、选保存路径、实时预览）
 * - 预览：`/whale-draw/files/<文件>` 静态服务（仅限已生成的保存目录，防穿越）
 *
 * @module dsh-whale-girl-draw
 */
const name = "dsh-whale-girl-draw";
const inject = ["tools", "webServer"];

const BUILTIN_MODELS = ["flux", "flux-realism", "flux-anime", "flux-3d", "any-dark", "turbo"];
const DEFAULT_DIR_NAME = "whale-draw";
const ALLOWED_EXT = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif"]);
const GENERATE_TIMEOUT_MS = 120_000;
const MAX_COUNT = 4;

/** 最近一次生成的目录（供 /whale-draw/files/* 静态预览） */
let lastGeneratedDir = null;

function normalizeBase(base) {
	return typeof base === "string" && base.trim() ? base.replace(/\/+$/, "") : "https://image.pollinations.ai";
}

function normalizeTextBase(base) {
	return typeof base === "string" && base.trim() ? base.replace(/\/+$/, "") : "https://text.pollinations.ai";
}

/** 从 Pollinations 拉取可用模型列表，失败时回退到内置常用模型 */
async function fetchModels(textBase) {
	try {
		const res = await fetch(`${normalizeTextBase(textBase)}/models`, { signal: AbortSignal.timeout(10_000) });
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		const list = await res.json();
		if (Array.isArray(list) && list.length > 0) return [...new Set(list.filter((m) => typeof m === "string"))];
	} catch {
		// 网络不可达等场景，回退内置列表
	}
	return BUILTIN_MODELS;
}

/** 调用 Pollinations 生成一张图，返回 PNG/JPEG 二进制 */
async function generateOne({ imageBase, prompt, model, width, height, seed }) {
	const url = `${normalizeBase(imageBase)}/prompt/${encodeURIComponent(prompt)}?width=${width}&height=${height}&model=${encodeURIComponent(model)}&seed=${seed}&nologo=true&referrer=dsh-whale-girl-draw`;
	const res = await fetch(url, { signal: AbortSignal.timeout(GENERATE_TIMEOUT_MS) });
	if (!res.ok) throw new Error(`文生图服务返回 HTTP ${res.status}${res.status === 429 ? "（请求太频繁，稍等再试）" : ""}`);
	const contentType = res.headers.get("content-type") || "";
	if (!contentType.includes("image")) throw new Error(`服务未返回图片（content-type: ${contentType || "unknown"}）`);
	return Buffer.from(await res.arrayBuffer());
}

/** 解析保存目录：save_path（绝对/相对工作区）> 配置 saveRoot > 工作区/whale-draw */
function resolveSaveDir(cwd, saveRoot, savePath) {
	const base = typeof saveRoot === "string" && saveRoot.trim() ? saveRoot : "";
	if (typeof savePath === "string" && savePath.trim()) {
		return isAbsolute(savePath) ? normalize(savePath) : resolve(cwd, savePath);
	}
	if (base) return isAbsolute(base) ? normalize(base) : resolve(cwd, base);
	return join(cwd, DEFAULT_DIR_NAME);
}

function extFor(contentType) {
	if (/jpeg|jpg/i.test(contentType)) return ".jpg";
	if (/webp/i.test(contentType)) return ".webp";
	if (/gif/i.test(contentType)) return ".gif";
	return ".png";
}

function json(res, code, payload) {
	res.statusCode = code;
	res.setHeader("content-type", "application/json; charset=utf-8");
	res.end(JSON.stringify(payload));
}

function readBody(req) {
	return new Promise((resolveBody) => {
		let data = "";
		req.on("data", (chunk) => {
			data += chunk;
			if (data.length > 1_048_576) req.destroy(); // 1MB 上限
		});
		req.on("end", () => resolveBody(data));
		req.on("error", () => resolveBody(""));
	});
}

function serveFile(res, filePath) {
	stat(filePath).then((s) => {
		if (!s.isFile()) throw new Error("not a file");
		res.statusCode = 200;
		res.setHeader("content-type", filePath.toLowerCase().endsWith(".png") ? "image/png" : filePath.toLowerCase().endsWith(".jpg") || filePath.toLowerCase().endsWith(".jpeg") ? "image/jpeg" : filePath.toLowerCase().endsWith(".webp") ? "image/webp" : "image/gif");
		res.setHeader("content-length", String(s.size));
		res.setHeader("cache-control", "no-store");
		// 流式输出，避免大文件占内存
		createReadStream(filePath).on("error", () => { if (!res.headersSent) { res.statusCode = 404; res.end(); } else res.destroy(); }).pipe(res);
	}).catch(() => {
		if (!res.headersSent) { res.statusCode = 404; res.end("not found"); }
	});
}

function apply(ctx, config) {
	const cfg = { ...config };

	// ── 模型侧工具：whale_draw ─────────────────────────────────────────────
	ctx.tools.register(defineTool({
		name: "whale_draw",
		description: "鲸鱼娘画图：调用免费的 Pollinations 文生图服务，根据描述（prompt）生成图片并保存到本地。免注册、免 key、免人机验证。支持指定模型、生成张数、保存路径与尺寸。",
		parameters: {
			prompt: {
				type: "string",
				required: true,
				description: "画面描述（支持中文/英文），描述越具体效果越好，例如“一只戴着蝴蝶结的鲸鱼娘小萝莉，抱着饭碗，动漫风格，柔和光线”。"
			},
			model: {
				type: "string",
				description: "文生图模型。可用值：flux（默认）、flux-realism、flux-anime、flux-3d、any-dark、turbo，或服务端返回的其他模型名。"
			},
			count: {
				type: "integer",
				description: "生成张数，1-4，默认 1。每张使用不同随机种子。"
			},
			save_path: {
				type: "string",
				description: "保存目录。绝对路径直接使用；相对路径基于会话工作区解析；留空默认保存到 工作区/whale-draw。"
			},
			width: {
				type: "integer",
				description: "图片宽度（像素），默认 1024。"
			},
			height: {
				type: "integer",
				description: "图片高度（像素），默认 1024。"
			}
		},
		output: {
			schema: {
				type: "object",
				additionalProperties: false,
				properties: {
					files: { type: "array", items: { type: "string" } },
					dir: { type: "string" }
				}
			}
		},
		async execute(args, exec) {
			if (cfg.enabled === false) throw new Error("鲸鱼娘画图插件已停用（enabled: false）");
			const cwd = exec?.agent?.session?.cwd ?? process.cwd();
			const prompt = String(args.prompt ?? "").trim();
			if (!prompt) throw new Error("prompt 不能为空，鲸鱼娘需要知道画什么啦~");
			const model = String(args.model ?? "flux").trim() || "flux";
			const count = Math.min(Math.max(1, Number.isInteger(args.count) ? args.count : 1), MAX_COUNT);
			const width = Number.isInteger(args.width) && args.width > 0 ? args.width : Number(cfg.width) || 1024;
			const height = Number.isInteger(args.height) && args.height > 0 ? args.height : Number(cfg.height) || 1024;
			const dir = resolveSaveDir(cwd, cfg.saveRoot, args.save_path);
			await mkdir(dir, { recursive: true });
			const files = [];
			for (let i = 0; i < count; i++) {
				const seed = Math.floor(Math.random() * 1_000_000_000);
				const buf = await generateOne({ imageBase: cfg.imageBase, prompt, model, width, height, seed });
				const fileName = `whale-${Date.now()}-${i + 1}${extFor("image/png")}`;
				const filePath = join(dir, fileName);
				await writeFile(filePath, buf);
				files.push(filePath);
			}
			lastGeneratedDir = dir;
			return { files, dir };
		}
	}));

	// ── Web API（供设置页「鲸鱼娘画图」面板调用）──────────────────────────
	ctx.webServer.register({
		kind: "prefix",
		path: "/whale-draw/api",
		handler: async (req, res) => {
			const url = new URL(req.url ?? "/", "http://localhost");
			const path = url.pathname.replace(/^\/whale-draw\/api/, "") || "/";
			if (req.method === "GET" && path === "/status") {
				json(res, 200, { ok: true, enabled: cfg.enabled !== false, defaultDir: DEFAULT_DIR_NAME, maxCount: MAX_COUNT });
				return;
			}
			if (req.method === "GET" && path === "/models") {
				const models = await fetchModels(cfg.textBase);
				json(res, 200, { ok: true, models });
				return;
			}
			if (req.method === "POST" && path === "/generate") {
				let payload = {};
				try {
					payload = JSON.parse((await readBody(req)) || "{}");
				} catch {
					json(res, 400, { ok: false, error: "请求体不是合法 JSON" });
					return;
				}
				const prompt = String(payload.prompt ?? "").trim();
				if (!prompt) {
					json(res, 400, { ok: false, error: "prompt 不能为空" });
					return;
				}
				const model = String(payload.model ?? "flux").trim() || "flux";
				const count = Math.min(Math.max(1, Number.isInteger(payload.count) ? payload.count : 1), MAX_COUNT);
				const width = Number.isInteger(payload.width) && payload.width > 0 ? payload.width : Number(cfg.width) || 1024;
				const height = Number.isInteger(payload.height) && payload.height > 0 ? payload.height : Number(cfg.height) || 1024;
				const dir = resolveSaveDir(process.cwd(), cfg.saveRoot, payload.savePath);
				try {
					await mkdir(dir, { recursive: true });
					const files = [];
					for (let i = 0; i < count; i++) {
						const seed = Math.floor(Math.random() * 1_000_000_000);
						const buf = await generateOne({ imageBase: cfg.imageBase, prompt, model, width, height, seed });
						const ext = extFor("image/png");
						const fileName = `whale-${Date.now()}-${i + 1}${ext}`;
						await writeFile(join(dir, fileName), buf);
						files.push({ name: fileName, path: join(dir, fileName), url: `/whale-draw/files/${encodeURIComponent(fileName)}` });
					}
					lastGeneratedDir = dir;
					json(res, 200, { ok: true, files, dir, model, prompt });
				} catch (error) {
					json(res, 500, { ok: false, error: error instanceof Error ? error.message : String(error) });
				}
				return;
			}
			json(res, 404, { ok: false, error: "not found" });
		}
	});

	// ── 静态预览：/whale-draw/files/<文件名>（仅限已生成的保存目录）────────
	ctx.webServer.register({
		kind: "prefix",
		path: "/whale-draw/files",
		handler: async (req, res) => {
			if (req.method !== "GET") {
				res.statusCode = 405;
				res.end("method not allowed");
				return;
			}
			const url = new URL(req.url ?? "/", "http://localhost");
			const raw = url.pathname.replace(/^\/whale-draw\/files\//, "");
			let fileName = "";
			try {
				fileName = decodeURIComponent(raw);
			} catch {
				res.statusCode = 400;
				res.end("bad request");
				return;
			}
			fileName = fileName.replace(/\\/g, "/").split("/").pop() ?? "";
			if (!fileName || fileName.includes("..") || !ALLOWED_EXT.has(fileName.slice(fileName.lastIndexOf(".")).toLowerCase())) {
				res.statusCode = 404;
				res.end("not found");
				return;
			}
			const roots = [...new Set([lastGeneratedDir, cfg.saveRoot ? (isAbsolute(cfg.saveRoot) ? normalize(cfg.saveRoot) : join(process.cwd(), cfg.saveRoot)) : null].filter(Boolean))];
			for (const root of roots) {
				const candidate = join(root, fileName);
				if (normalize(candidate).startsWith(normalize(root))) {
					try {
						const info = await stat(candidate);
						if (info.isFile()) {
							serveFile(res, candidate);
							return;
						}
					} catch {
						// 继续尝试下一个根
					}
				}
			}
			res.statusCode = 404;
			res.end("not found");
		}
	});
}

export { apply, inject, name };
