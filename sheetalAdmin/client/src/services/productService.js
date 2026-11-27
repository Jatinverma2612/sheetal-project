import { API_BASE_URL } from "./api";

// Helper function to get auth headers from localStorage
const getAuthHeaders = () => {
  if (typeof window === "undefined") return {};
  const token =
    localStorage.getItem("token") || localStorage.getItem("adminToken");
  return token ? { Authorization: `Bearer ${token}` } : {};
};

const handleResponse = async (res) => {
  let data;
  try {
    data = await res.json();
  } catch (err) {
    throw new Error(
      `Server error (${res.status}): ${res.statusText || "Request failed"}`,
    );
  }
  if (!res.ok) {
    if (res.status === 401) {
      if (typeof window !== "undefined") {
        localStorage.removeItem("token");
        document.cookie = "token=; path=/; max-age=0";
        document.cookie = "token=; path=/; max-age=0; SameSite=None; Secure";
        document.cookie = "token=; path=/; max-age=0; SameSite=Lax; Secure";
      }
      return { success: false, unauthorized: true, message: data?.message || "Invalid or expired token" };
    }
    throw new Error(data?.message || "Something went wrong");
  }
  return data;
};

// Timeout helper (defaults to 60s for file uploads to prevent infinite hangs)
const fetchWithTimeout = async (url, options = {}, timeoutMs = 60000) => {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      ...options,
      signal: options.signal || controller.signal,
    });
    return res;
  } catch (err) {
    if (err.name === "AbortError") {
      throw new Error(
        "Request timed out (server took longer than 60s). Please check image sizes and connection.",
      );
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }
};

export const getProducts = async (
  page = 1,
  limit = 50,
  search = "",
  category = "",
  sort = "",
) => {
  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });

  if (search) params.set("search", search);
  if (category && category !== "all") params.set("category", category);
  if (sort) params.set("sort", sort);

  const res = await fetch(
    `${API_BASE_URL}/products/all?${params.toString()}`,
    {
      credentials: "include",
      headers: getAuthHeaders(),
    },
  );
  return handleResponse(res);
};

export const createProduct = async (formData) => {
  const res = await fetchWithTimeout(`${API_BASE_URL}/products/admin/new`, {
    method: "POST",
    credentials: "include",
    headers: getAuthHeaders(),
    body: formData,
  });
  return handleResponse(res);
};

export const updateProduct = async (id, formData) => {
  const res = await fetchWithTimeout(`${API_BASE_URL}/products/admin/${id}`, {
    method: "PUT",
    credentials: "include",
    headers: getAuthHeaders(),
    body: formData,
  });
  return handleResponse(res);
};

export const deleteProduct = async (id) => {
  const res = await fetch(`${API_BASE_URL}/products/admin/${id}`, {
    method: "DELETE",
    credentials: "include",
    headers: getAuthHeaders(),
  });
  return handleResponse(res);
};

export const getProductStats = async () => {
  const res = await fetch(`${API_BASE_URL}/products/admin/stats`, {
    credentials: "include",
    headers: getAuthHeaders(),
  });
  return handleResponse(res);
};

export const bulkImportProducts = async (formData) => {
  const res = await fetchWithTimeout(`${API_BASE_URL}/products/admin/import`, {
    method: "POST",
    credentials: "include",
    headers: getAuthHeaders(),
    body: formData,
  });
  return handleResponse(res);
};

export const bulkUpdateProductSeo = async (products) => {
  const res = await fetchWithTimeout(
    `${API_BASE_URL}/products/admin/bulk-update-seo`,
    {
      method: "POST",
      credentials: "include",
      headers: {
        ...getAuthHeaders(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ products }),
    },
  );
  return handleResponse(res);
};

export const bulkGenerateProductSeo = async (productIds) => {
  const res = await fetchWithTimeout(
    `${API_BASE_URL}/products/admin/bulk-generate-seo`,
    {
      method: "POST",
      credentials: "include",
      headers: {
        ...getAuthHeaders(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ productIds }),
    },
  );
  return handleResponse(res);
};

export const downloadSampleExcel = async () => {
  const res = await fetch(`${API_BASE_URL}/products/admin/sample-excel`, {
    credentials: "include",
    headers: getAuthHeaders(),
  });
  if (!res.ok) throw new Error("Failed to download sample file");
  return res.blob();
};

export const getProductDetails = async (id) => {
  const res = await fetch(`${API_BASE_URL}/products/detail/${id}`, {
    credentials: "include",
  });
  return handleResponse(res);
};

export const getLowStockProducts = async () => {
  try {
    const res = await fetch(`${API_BASE_URL}/products/admin/low-stock`, {
      credentials: "include",
      headers: getAuthHeaders(),
    });
    return await handleResponse(res);
  } catch (err) {
    console.warn("Failed to fetch low stock products:", err?.message || err);
    return { success: false, data: [] };
  }
};

export const getAdminReviews = async (page = 1, limit = 50, status = "all") => {
  const res = await fetch(
    `${API_BASE_URL}/products/admin/reviews?page=${page}&limit=${limit}&status=${status}`,
    {
      credentials: "include",
      headers: getAuthHeaders(),
    }
  );
  return handleResponse(res);
};

export const updateReviewStatusAdmin = async (id, data) => {
  const res = await fetch(`${API_BASE_URL}/products/admin/reviews/${id}`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeaders(),
    },
    credentials: "include",
    body: JSON.stringify(data),
  });
  return handleResponse(res);
};

export const deleteReviewAdmin = async (id) => {
  const res = await fetch(`${API_BASE_URL}/products/admin/reviews?id=${id}`, {
    method: "DELETE",
    credentials: "include",
    headers: getAuthHeaders(),
  });
  return handleResponse(res);
};

export const incrementProductView = async (slug) => {
  try {
    await fetch(`${API_BASE_URL}/products/view/${slug}`, { method: "PATCH" });
  } catch (err) {
    // Silent fail — don't block UX for a view count
    console.error("View increment failed:", err);
  }
};

// Admin dashboard
export const getMostViewedProducts = async (
  limit = 5,
  periodOrOptions = "overall",
  refDate = "",
) => {
  const query = new URLSearchParams({ limit: String(limit) });

  if (typeof periodOrOptions === "object" && periodOrOptions !== null) {
    const { period, refDate: nextRefDate, startDate, endDate } = periodOrOptions;
    if (period) query.set("period", period);
    if (nextRefDate) query.set("refDate", nextRefDate);
    if (startDate) query.set("startDate", startDate);
    if (endDate) query.set("endDate", endDate);
  } else {
    query.set("period", periodOrOptions);
    if (refDate) query.set("refDate", refDate);
  }

  const res = await fetch(`${API_BASE_URL}/products/admin/most-viewed?${query}`, {
    credentials: "include",
    headers: getAuthHeaders(),
  });
  const data = await res.json();
  if (!data.success) throw new Error(data.message);
  return data.items;
};

// ── Updated: accepts an optional `starred` boolean to SET state explicitly.
// ── When undefined (single-item toggle), the backend falls back to toggling.
export const starProduct = async (id, starred) => {
  const res = await fetch(`${API_BASE_URL}/products/admin/${id}/star`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeaders(),
    },
    credentials: "include",
    // Only send body when a specific state is requested
    body: JSON.stringify(starred !== undefined ? { starred } : {}),
  });
  return res.json();
};

export const reorderProducts = async (orderedIds) => {
  const res = await fetch(`${API_BASE_URL}/products/admin/reorder`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeaders(),
    },
    credentials: "include",
    body: JSON.stringify({ orderedIds }),
  });
  return handleResponse(res);
};

export const reorderSingleProduct = async (productIdOrIds, payload) => {
  const body = { ...payload };
  if (Array.isArray(productIdOrIds)) {
    body.productIds = productIdOrIds;
  } else {
    body.productId = productIdOrIds;
  }

  const res = await fetch(`${API_BASE_URL}/products/admin/reorder`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeaders(),
    },
    credentials: "include",
    body: JSON.stringify(body),
  });
  return handleResponse(res);
};

export const getColors = async () => {
  const res = await fetch(`${API_BASE_URL}/colors`, {
    credentials: "include",
    headers: getAuthHeaders(),
  });
  return handleResponse(res);
};

export const createColor = async (colorData) => {
  const res = await fetch(`${API_BASE_URL}/colors`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeaders(),
    },
    credentials: "include",
    body: JSON.stringify(colorData),
  });
  return handleResponse(res);
};

export const updateColor = async (id, colorData) => {
  const res = await fetch(`${API_BASE_URL}/colors/${id}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeaders(),
    },
    credentials: "include",
    body: JSON.stringify(colorData),
  });
  return handleResponse(res);
};

export const deleteColor = async (id) => {
  const res = await fetch(`${API_BASE_URL}/colors/${id}`, {
    method: "DELETE",
    credentials: "include",
    headers: getAuthHeaders(),
  });
  return handleResponse(res);
};