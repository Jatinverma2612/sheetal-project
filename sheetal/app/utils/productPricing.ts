/**
 * Central product pricing utility for StudioBySheetal storefront.
 * Standardizes calculation of selling price, MRP, and discount percentage
 * across Product List, Product Detail, Similar Products, Collections, and Recently Viewed.
 */

export interface ProductPriceInfo {
  price: number;
  mrp: number;
  discount: string;
  hasDiscount: boolean;
}

/**
 * Computes standard display prices for any product:
 * - Scans variant sizes for valid, positive selling prices (> 0).
 * - Prioritizes in-stock sizes (stock > 0) so out-of-stock sizes never skew display price.
 * - If and only if all sizes are out of stock, falls back to lowest price among all sizes.
 * - Correctly pairs the lowest selling price with its own regular MRP.
 * - If no size has a discount, mrp equals price (preventing strike-through ₹0.00).
 */
export function getProductDisplayPrice(product: any): ProductPriceInfo {
  let lowestInStockPrice = Infinity;
  let matchingInStockMrp = Infinity;

  let lowestAllPrice = Infinity;
  let matchingAllMrp = Infinity;

  const variants = Array.isArray(product?.variants) ? product.variants : [];
  for (const variant of variants) {
    const sizes = Array.isArray(variant?.sizes) ? variant.sizes : [];
    for (const size of sizes) {
      const regPrice = Number(size?.price) || 0;
      const discPrice = Number(size?.discountPrice) || 0;
      const stock = Number(size?.stock) || 0;

      // Real discount exists only if discountPrice > 0 and discountPrice < regPrice
      const isDiscounted = discPrice > 0 && discPrice < regPrice;
      const effective = isDiscounted ? discPrice : regPrice;

      if (effective > 0) {
        // Track overall lowest across all sizes (fallback when entire product is out of stock)
        if (effective < lowestAllPrice) {
          lowestAllPrice = effective;
          matchingAllMrp = regPrice > 0 ? regPrice : effective;
        }

        // Track lowest among in-stock sizes
        if (stock > 0 && effective < lowestInStockPrice) {
          lowestInStockPrice = effective;
          matchingInStockMrp = regPrice > 0 ? regPrice : effective;
        }
      }
    }
  }

  // Prioritize in-stock sizes; fall back to all sizes if no in-stock size has a valid price
  let lowestSellingPrice =
    lowestInStockPrice !== Infinity ? lowestInStockPrice : lowestAllPrice;
  let matchingMrp =
    lowestInStockPrice !== Infinity ? matchingInStockMrp : matchingAllMrp;

  // Fallback to top-level price if variants had no valid sizes
  if (lowestSellingPrice === Infinity) {
    const topPrice = Number(product?.price) || 0;
    const topMrp = Number(product?.mrp) || topPrice;
    if (topPrice > 0) {
      lowestSellingPrice = topPrice;
      matchingMrp = topMrp > 0 ? topMrp : topPrice;
    } else {
      lowestSellingPrice = 0;
      matchingMrp = 0;
    }
  }

  const hasDiscount = matchingMrp > 0 && lowestSellingPrice < matchingMrp;
  const discountPercent = hasDiscount
    ? Math.round(((matchingMrp - lowestSellingPrice) / matchingMrp) * 100)
    : 0;

  return {
    price: lowestSellingPrice,
    mrp: matchingMrp > 0 ? matchingMrp : lowestSellingPrice,
    discount: discountPercent > 0 ? `${discountPercent}%` : "",
    hasDiscount,
  };
}
