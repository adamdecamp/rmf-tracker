// Lets the page check's driver load the server modules outside Next.js (the same resolution hooks the integration tests use).
import { register } from "node:module";
register("../../tests/harness/hooks.mjs", import.meta.url);
