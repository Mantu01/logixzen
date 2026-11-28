import { config } from "@repo/eslint-config/react-internal";

export default config.map((entry) => {
  if (entry.languageOptions?.parserOptions?.babelOptions) {
    return {
      ...entry,
      files: ["**/*.{ts,tsx}"],
      languageOptions: {
        ...entry.languageOptions,
        parserOptions: {
          ...entry.languageOptions.parserOptions,
          babelOptions: {
            presets: ["@babel/preset-typescript"],
            parserOpts: { plugins: ["jsx", "typescript"] },
          },
        },
      },
      rules: {
        ...entry.rules,
        "no-unused-vars": "off",
        "no-undef": "off",
      },
    };
  }
  return entry.files
    ? entry
    : {
        ...entry,
        files: ["**/*.{js,mjs,cjs,ts,tsx}"],
      };
});
