import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  images: {
    // Next 16 only serves qualities declared here. 90 is for the avatars
    // rendered large (night carousel, reveal, death curtain) — at 75 the soft
    // gradients in the portraits band visibly once they are 200px+.
    qualities: [75, 90],
  },
  partialPrefetching: true,
  reactCompiler: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
