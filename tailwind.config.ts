import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./lib/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        ink: "#102A43",
        mist: "#F0F4F8",
        sea: "#2B6CB0",
        leaf: "#2F855A",
        ember: "#C05621",
        slate: "#334E68",
      },
      boxShadow: {
        soft: "0 8px 30px rgba(16, 42, 67, 0.12)",
      },
      backgroundImage: {
        "paper-gradient": "radial-gradient(circle at top left, rgba(43,108,176,0.2), rgba(47,133,90,0.1), transparent 60%)",
      },
    },
  },
  plugins: [],
};

export default config;