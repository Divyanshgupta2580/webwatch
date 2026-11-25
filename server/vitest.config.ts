import os from "node:os";
import path from "node:path";
import { defineConfig } from "vitest/config";

// Tests must never touch the real data folder (deleting a test site removes that site id's screenshots).
export default defineConfig({ test: { env: { WEBWATCH_DATA_DIR: path.join(os.tmpdir(), "webwatch-test") } } });
