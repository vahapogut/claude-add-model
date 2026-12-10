import { cp, mkdir, rm } from "node:fs/promises";

await mkdir("dist/main", { recursive: true });
await cp("src/main/preload.cjs", "dist/main/preload.cjs");
// Start from an empty folder so files removed from src/renderer are not packaged.
await rm("dist/renderer", { recursive: true, force: true });
await cp("src/renderer", "dist/renderer", { recursive: true });
// Window, taskbar, and tray icon. Regenerate it with `npm run icon`.
await cp("build/icon.png", "dist/icon.png");
