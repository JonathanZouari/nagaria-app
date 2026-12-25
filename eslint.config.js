import js from "@eslint/js";
import globals from "globals";

export default [
  { ignores: ["**/questionnaire/", "backend/", "playwright-report/", "test-results/"] },
  js.configs.recommended,
  { files: ["frontend/*.js"], languageOptions: { globals: globals.browser } },
  { files: ["**/*.mjs", "e2e/*.js", "*.config.js"], languageOptions: { globals: { ...globals.node, ...globals.browser } } },
];
