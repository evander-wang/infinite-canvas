import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ModelExecutionError } from "@infinite-canvas/shared/model-http";

/** 复用 Worker 的上传协议和本地配置。私有签名只在本地服务内生成。 */
export async function uploadNvwaReference(blob: Blob, kind: "image" | "video" | "audio", signal: AbortSignal): Promise<string> {
    signal.throwIfAborted();
    if (!blob.size || !blob.type.startsWith(kind + "/")) throw new ModelExecutionError("MODEL_REFERENCE_MISSING");
    const root = process.env.INFINITE_CANVAS_NVWA_BACKEND;
    if (!root || !path.isAbsolute(root)) throw new ModelExecutionError("SCRIPT_NVWA_UNAVAILABLE");
    const { uploader, config } = await loadUploadSettings(root);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const mime = blob.type.split(";")[0].toLowerCase();
    try {
        const result = await uploader.postNvwaUpload(config, fetch, Date.now, {
            kind: uploader.uploadKind(mime), extension: uploader.extensionFor(mime),
            body: bytes, sizeBytes: bytes.byteLength, bodyMd5: createHash("md5").update(bytes).digest("base64"), signal,
        });
        uploader.assertUploadSucceeded(result, "result");
        const url = new URL(uploader.secureNvwaUploadedUrl(uploader.uploadedUrlFrom(result.body)));
        if (url.protocol !== "https:" || url.username || url.password) throw new Error("Invalid upload URL");
        return url.href;
    } catch {
        signal.throwIfAborted();
        throw new ModelExecutionError("SCRIPT_NVWA_UPLOAD_FAILED");
    }
}

async function loadUploadSettings(root: string) {
    try {
        const require = createRequire(path.join(root, "package.json"));
        const { parse } = require("smol-toml");
        const { upload: config } = parse(await readFile(path.join(root, "config/reels.local.toml"), "utf8"));
        if (![config.domain, config.cv, config.appId, config.appToken].every(value => typeof value === "string" && value.trim())) throw new Error("Incomplete upload configuration");
        const uploader = await import(pathToFileURL(path.join(root, "dist/src/resource/nvwaUpload.js")).href);
        return { uploader, config };
    } catch {
        throw new ModelExecutionError("SCRIPT_NVWA_UNAVAILABLE");
    }
}
