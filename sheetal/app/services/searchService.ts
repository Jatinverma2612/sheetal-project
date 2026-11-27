import { apiFetch } from "./api";

export const searchService = async (query: string) => {
  const trimmed = query.trim();
  if (!trimmed) return { success: true, results: [] };
  return apiFetch(`/search?q=${encodeURIComponent(trimmed)}`);
};

