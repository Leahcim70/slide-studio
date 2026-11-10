import type { NextConfig } from "next";
const config: NextConfig = {
  serverExternalPackages: ["pdf-parse", "pptxgenjs"],
  // Projektordner explizit, sonst wählt Next eine Lockdatei im Elternordner als Root.
  outputFileTracingRoot: __dirname,
  turbopack: { root: __dirname },
};
export default config;
