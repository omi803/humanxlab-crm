/** @type {import('next').NextConfig} */
const nextConfig = { output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : process.env.NEXT_OUTPUT === "export" ? "export" : undefined, reactStrictMode: true };
export default nextConfig;
