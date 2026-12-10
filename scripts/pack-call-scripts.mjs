import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createCallScriptArchive, readCallScriptArchive } from "../packages/workbench/src/lib/call-script-archive.ts";
import { seedance25Protocols } from "./seedance25-nvwa-protocols.mjs";

async function standalone(id, name, description) {
    const source = await readFile(new URL(`./${id}.js`, import.meta.url), "utf8");
    return { id, name, description, capability: "video", source };
}

const archives = [
    ["seedance-token168-nvwa", [await standalone("seedance-token168-nvwa", "Seedance 2.0 · 女娲上传 · Token168 URL", "通过女娲上传参考图片和视频，使用 Token168 URL 接口创建、查询和下载。")]],
    ["seedance-2.5-edit-extend-nvwa", seedance25Protocols],
    ["happywan-token168", [await standalone("happywan-token168", "HappyWan · Token168 DashScope", "happywan 和 happywan-prime 共用；提交 DashScope 异步任务并下载成片。")]],
];
const output = new URL("../dist/call-scripts/", import.meta.url);
await mkdir(output, { recursive: true });
for (const [name, scripts] of archives) {
    const file = new URL(name + ".zip", output);
    const archive = await createCallScriptArchive(scripts);
    await writeFile(file, new Uint8Array(await archive.arrayBuffer()));
    const imported = await readCallScriptArchive(new Blob([await readFile(file)]));
    assert.equal(imported.length, scripts.length);
    for (const [index, original] of scripts.entries()) {
        const { id, name, description, capability, source } = imported[index];
        assert.deepEqual({ id, name, description, capability, source }, original);
    }
    console.log(fileURLToPath(file));
}
