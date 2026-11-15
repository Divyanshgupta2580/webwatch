const ts = () => new Date().toISOString().replace("T", " ").slice(0, 19);
const quiet = process.env.WEBWATCH_QUIET === "1";

export const log = {
  info: (...a: unknown[]) => !quiet && console.log(`[${ts()}]`, ...a),
  warn: (...a: unknown[]) => !quiet && console.warn(`[${ts()}] WARN`, ...a),
  error: (...a: unknown[]) => console.error(`[${ts()}] ERROR`, ...a),
};
