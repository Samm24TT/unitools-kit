import js from "@eslint/js";
import nextPlugin from "@next/eslint-plugin-next";
import { defineConfig, globalIgnores } from "eslint/config";
import reactX from "eslint-plugin-react-x";
import tseslint from "typescript-eslint";

export default defineConfig([
  globalIgnores([
    ".next/**",
    "out/**",
    "coverage/**",
    "test-results/**",
    "playwright-report/**",
    "blob-report/**",
    "playwright/.auth/**",
    "playwright/.cache/**",
    "next-env.d.ts",
  ]),
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ["**/*.{js,jsx,ts,tsx}"],
    languageOptions: {
      parserOptions: {
        ecmaFeatures: { jsx: true },
      },
    },
    plugins: { "react-x": reactX },
    rules: {
      "react-x/no-missing-key": "error",
      "react-x/no-nested-component-definitions": "error",
      "react-x/rules-of-hooks": "error",
      "react-x/exhaustive-deps": "error",
    },
  },
  nextPlugin.configs["core-web-vitals"],
]);
