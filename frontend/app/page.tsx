"use client";
import { useMemo } from "react";
import App from "../src/components/App";
import { httpBackend } from "../src/lib/httpBackend";

// Empty = same website as the API (the single-service deploy). For local dev set NEXT_PUBLIC_API_URL=http://localhost:8000
const API = process.env.NEXT_PUBLIC_API_URL ?? "";

export default function Page() {
  const backend = useMemo(() => httpBackend(API), []);
  return <App backend={backend} />;
}
