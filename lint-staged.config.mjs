const config = {
  "*.{js,mjs,cjs,ts,jsx,tsx,css,json}": [
    "biome check --write --no-errors-on-unmatched",
  ],
  "app/**/*.{ts,tsx}": () => "pnpm --filter chat-bot-app typecheck",
  "web/**/*.{ts,tsx}": () => "pnpm --filter discord-bot-web typecheck",
};

export default config;
