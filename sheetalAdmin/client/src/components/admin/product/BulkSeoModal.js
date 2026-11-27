"use client";

import { useState, useEffect } from "react";
import {
  X,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Eye,
  Code,
  Loader2,
  Save,
  RotateCcw,
} from "lucide-react";
import toast from "react-hot-toast";
import { bulkUpdateProductSeo } from "@/services/productService";

export default function BulkSeoModal({
  isOpen,
  onClose,
  selectedProducts = [],
  onSuccess,
}) {
  const [items, setItems] = useState([]);
  const [saving, setSaving] = useState(false);
  const [activeSchemaModalIdx, setActiveSchemaModalIdx] = useState(null);

  // Initialize state whenever modal opens or selectedProducts change
  useEffect(() => {
    if (!isOpen || !Array.isArray(selectedProducts)) return;

    const initial = selectedProducts.map((p) => {
      const name = p.name || "Product";
      const catName = p.category?.name || "Ethnic Wear";
      const catSlug = p.category?.slug || "products";
      const cleanDesc = (p.shortDescription || p.description || "")
        .replace(/<[^>]*>?/gm, "")
        .replace(/[*#_`~-]/g, "")
        .replace(/\s+/g, " ")
        .trim();

      const defaultTitle = `${name} | Studio By Sheetal`.slice(0, 60);
      const defaultDesc = cleanDesc.length >= 20
        ? (cleanDesc.length > 160 ? `${cleanDesc.slice(0, 157)}...` : cleanDesc)
        : `Buy ${name} online at Studio By Sheetal. Premium designer ${catName} crafted with exquisite detail.`.slice(0, 160);

      const defaultKeywords = [
        name,
        catName,
        p.subCategory,
        p.fabric,
        p.occasion,
        p.work,
        ...(Array.isArray(p.tags) ? p.tags : []),
      ]
        .filter(Boolean)
        .join(", ");

      const defaultCanonical = p.canonicalUrl || `https://studiobysheetal.com/${catSlug}/${p.slug || ""}`;

      let schemaPreview = p.seoSchema || "";
      if (!schemaPreview) {
        const firstVariant = p.variants?.[0];
        const firstSize = firstVariant?.sizes?.[0];
        const price = firstSize?.discountPrice > 0 ? firstSize.discountPrice : (firstSize?.price || 0);
        const images = [p.mainImage?.url, ...(p.images || []).map((im) => typeof im === "string" ? im : im?.url)].filter(Boolean);

        try {
          schemaPreview = JSON.stringify({
            "@context": "https://schema.org",
            "@type": "Product",
            name,
            image: images.length > 0 ? images : undefined,
            description: defaultDesc,
            sku: p.sku || undefined,
            offers: {
              "@type": "Offer",
              url: defaultCanonical,
              priceCurrency: "INR",
              price,
              availability: (p.stock > 0 || (p.variants || []).some((v) => (v.sizes || []).some((s) => s.stock > 0)))
                ? "https://schema.org/InStock"
                : "https://schema.org/OutOfStock",
              itemCondition: "https://schema.org/NewCondition",
            },
          }, null, 2);
        } catch {
          schemaPreview = "";
        }
      }

      return {
        productId: p._id,
        name,
        sku: p.sku || "-",
        slug: p.slug || "",
        categoryName: catName,
        imageUrl: p.mainImage?.url || "",
        metaTitle: p.metaTitle || defaultTitle,
        metaDescription: p.metaDescription || defaultDesc,
        metaKeywords: p.metaKeywords || defaultKeywords,
        canonicalUrl: defaultCanonical,
        seoSchema: schemaPreview,
        hasDbSchema: Boolean(p.seoSchema),
        autoGenerateSchema: !p.seoSchema,
        isCustomized: Boolean(p.metaTitle && p.metaDescription),
      };
    });

    setItems(initial);
  }, [isOpen, selectedProducts]);

  if (!isOpen) return null;

  const handleFieldChange = (index, field, value) => {
    setItems((prev) => {
      const copy = [...prev];
      copy[index] = { ...copy[index], [field]: value, isCustomized: true };
      return copy;
    });
  };

  const autoGenerateSingle = (index) => {
    setItems((prev) => {
      const copy = [...prev];
      const p = selectedProducts[index] || {};
      const name = copy[index].name;
      const catName = copy[index].categoryName;
      const cleanDesc = (p.shortDescription || p.description || "")
        .replace(/<[^>]*>?/gm, "")
        .replace(/[*#_`~-]/g, "")
        .replace(/\s+/g, " ")
        .trim();

      const newTitle = `${name} | Studio By Sheetal`.slice(0, 60);
      const newDesc = cleanDesc.length >= 20
        ? (cleanDesc.length > 160 ? `${cleanDesc.slice(0, 157)}...` : cleanDesc)
        : `Buy ${name} online at Studio By Sheetal. Premium designer ${catName} crafted with exquisite detail.`.slice(0, 160);

      copy[index] = {
        ...copy[index],
        metaTitle: newTitle,
        metaDescription: newDesc,
        autoGenerateSchema: true,
      };
      return copy;
    });
    toast.success(`Auto-generated SEO for "${items[index]?.name}"`);
  };

  const autoGenerateAll = () => {
    setItems((prev) =>
      prev.map((item, index) => {
        const p = selectedProducts[index] || {};
        const cleanDesc = (p.shortDescription || p.description || "")
          .replace(/<[^>]*>?/gm, "")
          .replace(/[*#_`~-]/g, "")
          .replace(/\s+/g, " ")
          .trim();

        return {
          ...item,
          metaTitle: `${item.name} | Studio By Sheetal`.slice(0, 60),
          metaDescription: cleanDesc.length >= 20
            ? (cleanDesc.length > 160 ? `${cleanDesc.slice(0, 157)}...` : cleanDesc)
            : `Buy ${item.name} online at Studio By Sheetal. Premium designer ${item.categoryName} crafted with exquisite detail.`.slice(0, 160),
          autoGenerateSchema: true,
        };
      })
    );
    toast.success(`Auto-generated SEO for all ${items.length} products`);
  };

  const handleSaveAll = async () => {
    setSaving(true);
    const loadingToast = toast.loading(`Saving SEO tags for ${items.length} products...`);

    try {
      const payload = items.map((it) => ({
        productId: it.productId,
        metaTitle: it.metaTitle,
        metaDescription: it.metaDescription,
        metaKeywords: it.metaKeywords,
        canonicalUrl: it.canonicalUrl,
        seoSchema: it.seoSchema,
        autoGenerateSchema: it.autoGenerateSchema,
      }));

      const res = await bulkUpdateProductSeo(payload);
      if (res.success) {
        toast.success(
          `Successfully updated SEO & Schema for ${res.data?.updatedCount || items.length} product(s)!`,
          { id: loadingToast }
        );
        onSuccess?.();
        onClose();
      } else {
        toast.error(res.message || "Failed to update SEO tags", { id: loadingToast });
      }
    } catch (err) {
      console.error("Bulk SEO error:", err);
      toast.error(err.message || "An unexpected error occurred", { id: loadingToast });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/60 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-5xl flex flex-col max-h-[92vh] overflow-hidden border border-slate-200">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
          <div>
            <div className="flex items-center gap-2">
              <span className="p-1.5 rounded-lg bg-teal-100 text-teal-700">
                <Sparkles size={18} />
              </span>
              <h2 className="text-lg font-bold text-slate-900">
                Bulk SEO & Meta Tags Manager
              </h2>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-200 text-slate-700">
                {items.length} product{items.length > 1 ? "s" : ""}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Edit Meta Titles, Descriptions, Keywords and auto-sync individual Google JSON-LD schemas.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={autoGenerateAll}
              className="inline-flex cursor-pointer items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-teal-700 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-xl transition-colors"
            >
              <Sparkles size={13} />
              Auto-Generate All ({items.length})
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="p-2 hover:bg-slate-200/60 rounded-full text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="p-6 overflow-y-auto flex-1 space-y-6">
          {items.map((item, index) => {
            const titleLen = item.metaTitle?.length || 0;
            const descLen = item.metaDescription?.length || 0;

            return (
              <div
                key={item.productId}
                className="rounded-xl border border-slate-200 p-4 bg-white shadow-xs hover:border-slate-300 transition-colors space-y-4"
              >
                {/* Product Summary Header */}
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-14 rounded-lg bg-slate-100 overflow-hidden flex items-center justify-center shrink-0 border border-slate-200">
                      {item.imageUrl ? (
                        <img
                          src={item.imageUrl}
                          alt={item.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span className="text-[10px] text-slate-400">No img</span>
                      )}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="text-sm font-bold text-slate-900 line-clamp-1">
                          {item.name}
                        </h4>
                        {item.hasDbSchema ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full shrink-0">
                            <CheckCircle2 size={11} className="text-emerald-600" />
                            Schema Active in DB
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full shrink-0">
                            <Sparkles size={11} className="text-amber-500" />
                            Auto-Generate on Save
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className="text-xs font-medium text-slate-500">
                          SKU: <strong className="text-slate-700">{item.sku}</strong>
                        </span>
                        <span className="text-slate-300">•</span>
                        <span className="text-xs font-medium text-slate-500">
                          {item.categoryName}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => autoGenerateSingle(index)}
                      className="inline-flex cursor-pointer items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                      title="Auto generate SEO tags based on product details"
                    >
                      <RotateCcw size={11} />
                      Auto-Fill
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setActiveSchemaModalIdx(
                          activeSchemaModalIdx === index ? null : index
                        )
                      }
                      className={`inline-flex cursor-pointer items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors ${
                        activeSchemaModalIdx === index
                          ? "bg-indigo-600 text-white"
                          : item.hasDbSchema
                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100"
                          : "bg-indigo-50 text-indigo-700 hover:bg-indigo-100"
                      }`}
                    >
                      <Code size={11} />
                      {activeSchemaModalIdx === index
                        ? "Hide Schema"
                        : item.hasDbSchema
                        ? "View Schema ✓"
                        : "Preview Schema"}
                    </button>
                  </div>
                </div>

                {/* Form Inputs Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Meta Title */}
                  <div>
                    <div className="flex justify-between items-center mb-1.5">
                      <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                        Meta Title
                      </label>
                      <span
                        className={`text-[11px] font-semibold ${
                          titleLen > 60
                            ? "text-rose-600"
                            : titleLen > 50
                            ? "text-amber-600"
                            : "text-slate-400"
                        }`}
                      >
                        {titleLen} / 60
                      </span>
                    </div>
                    <input
                      type="text"
                      value={item.metaTitle}
                      onChange={(e) =>
                        handleFieldChange(index, "metaTitle", e.target.value)
                      }
                      placeholder="Product SEO Title"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-800 outline-none transition focus:border-slate-900"
                    />
                  </div>

                  {/* Meta Keywords */}
                  <div>
                    <div className="flex justify-between items-center mb-1.5">
                      <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                        Meta Keywords
                      </label>
                      <span className="text-[11px] text-slate-400">Comma-separated</span>
                    </div>
                    <input
                      type="text"
                      value={item.metaKeywords}
                      onChange={(e) =>
                        handleFieldChange(index, "metaKeywords", e.target.value)
                      }
                      placeholder="e.g. dress, saree, ethnic wear"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-800 outline-none transition focus:border-slate-900"
                    />
                  </div>

                  {/* Meta Description (Full width) */}
                  <div className="md:col-span-2">
                    <div className="flex justify-between items-center mb-1.5">
                      <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                        Meta Description
                      </label>
                      <span
                        className={`text-[11px] font-semibold ${
                          descLen > 160
                            ? "text-rose-600"
                            : descLen > 140
                            ? "text-amber-600"
                            : "text-slate-400"
                        }`}
                      >
                        {descLen} / 160
                      </span>
                    </div>
                    <textarea
                      rows={2}
                      value={item.metaDescription}
                      onChange={(e) =>
                        handleFieldChange(index, "metaDescription", e.target.value)
                      }
                      placeholder="Brief search summary for search results"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-800 outline-none transition focus:border-slate-900"
                    />
                  </div>
                </div>

                {/* Google Snippet Live Preview */}
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 flex flex-col gap-0.5">
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                    <Eye size={12} className="text-slate-400" />
                    <span>Google Search Preview:</span>
                  </div>
                  <p className="text-sm font-semibold text-blue-700 hover:underline cursor-pointer truncate">
                    {item.metaTitle || item.name}
                  </p>
                  <p className="text-[11px] text-emerald-700 truncate">
                    {item.canonicalUrl || `https://studiobysheetal.com/${item.slug}`}
                  </p>
                  <p className="text-xs text-slate-600 line-clamp-2 mt-0.5">
                    {item.metaDescription || "No description provided."}
                  </p>
                </div>

                {/* Collapsible Schema JSON Editor */}
                {activeSchemaModalIdx === index && (
                  <div className="p-3 bg-slate-900 text-white rounded-xl space-y-2 animate-in fade-in duration-200">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-300 flex items-center gap-1.5">
                        <Code size={13} className="text-emerald-400" />
                        Individual JSON-LD Schema (Auto-synced on save)
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          handleFieldChange(index, "autoGenerateSchema", true);
                          handleFieldChange(index, "seoSchema", "");
                          toast.success("Schema reset to auto-generation");
                        }}
                        className="text-[11px] text-emerald-400 hover:underline cursor-pointer"
                      >
                        Reset to Auto
                      </button>
                    </div>
                    <textarea
                      rows={5}
                      value={item.seoSchema || ""}
                      onChange={(e) => {
                        handleFieldChange(index, "seoSchema", e.target.value);
                        handleFieldChange(index, "autoGenerateSchema", false);
                      }}
                      placeholder="// Custom JSON-LD schema or leave blank for auto-generation"
                      className="w-full bg-slate-950 font-mono text-xs text-emerald-300 p-2.5 rounded-lg border border-slate-800 outline-none focus:border-emerald-500"
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-100 flex items-center justify-between bg-slate-50/70">
          <p className="text-xs text-slate-500">
            Changes will update individual product SEO metadata and automatically synchronize Google Product schemas.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-200/70 rounded-xl transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSaveAll}
              disabled={saving || items.length === 0}
              className="inline-flex cursor-pointer items-center gap-2 px-5 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-black rounded-xl transition-colors disabled:opacity-50"
            >
              {saving ? (
                <>
                  <Loader2 size={14} className="animate-spin" />
                  Saving...
                </>
              ) : (
                <>
                  <Save size={14} />
                  Save SEO for {items.length} Product{items.length > 1 ? "s" : ""}
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
