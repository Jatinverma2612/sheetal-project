import { apiFetch } from "./api";

/**
 * Creates a COD (Cash on Delivery) order directly via the orders API.
 * For Online orders, use paymentService.createRazorpayPaymentLink instead.
 *
 * @param shippingAddress - The selected delivery address object
 * @param orderItems      - Array of cart items to order
 * @param pricing         - Price breakdown (itemsPrice, shippingPrice, taxPrice, totalPrice)
 */
export const createCODOrder = async (
  shippingAddress: object,
  billingAddress: object,
  orderItems: object[],
  email: string,
  pricing: {
    itemsPrice: number;
    shippingPrice: number;
    platformFee?: number;
    taxPrice?: number;
    totalPrice: number;
  },
  buyNowItems?: object[],
  cartItems?: object[],
  couponData?: {
    couponId?: string;
    couponCode?: string;
    discountPrice?: number;
  },
  recoveryAttribution?: {
    recoverySource?: string;
    recoveryStage?: number;
    recoveryCartId?: string;
    recoveryCycleId?: string;
  },
) => {
  return apiFetch("/orders/create", {
    method: "POST",
    body: JSON.stringify({
      orderItems,
      shippingAddress,
      billingAddress,
      email,
      paymentInfo: {
        method: "COD",
        status: "Pending",
      },
      ...(buyNowItems ? { buyNowItems } : {}),
      ...(cartItems ? { cartItems } : {}),
      ...(couponData ? couponData : {}),
      ...(recoveryAttribution ? recoveryAttribution : {}),
      ...pricing,
    }),
  });
};

/**
 * Fetches paginated orders for the currently logged-in customer.
 * @param page      - 1-based page number (default 1)
 * @param limit     - Items per page (default 10)
 * @param status    - Optional order status filter (Processing | Shipped | Delivered | Cancelled | Returned)
 * @param startDate - Optional ISO date string to filter orders placed on or after this date
 * @returns API response: { success, data: { orders, totalOrders, currentPage, totalPages, hasNextPage, hasPrevPage }, message }
 */
export const getMyOrders = async (
  page: number = 1,
  limit: number = 50,
  status?: string,
  startDate?: string,
) => {
  let url = `/orders/my-orders?page=${page}&limit=${limit}`;
  if (status && status !== "all") url += `&status=${status}`;
  if (startDate) url += `&startDate=${encodeURIComponent(startDate)}`;
  return apiFetch(url, { method: "GET" });
};

/**
 * Fetches a single order by its MongoDB _id.
 * The backend verifies the order belongs to the authenticated user.
 * @param orderId - MongoDB ObjectId string of the order
 * @returns API response: { success, data: Order, message }
 */
export const getOrderById = async (orderId: string) => {
  return apiFetch(`/orders/${orderId}`, { method: "GET" });
};

/**
 * Cancels an order belonging to the currently authenticated user.
 * @param orderId - MongoDB _id of the order
 * @param reason  - Optional cancellation reason
 */
export const cancelOrder = async (orderId: string, reason?: string) => {
  return apiFetch(`/orders/${orderId}/cancel`, {
    method: "PUT",
    body: JSON.stringify({ reason }),
  });
};

/**
 * Cancels a single item in an order belonging to the currently authenticated user.
 * @param orderId - MongoDB _id of the order
 * @param itemId  - MongoDB _id of the item inside orderItems
 * @param reason  - Optional cancellation reason
 */
export const cancelOrderItem = async (
  orderId: string,
  itemId: string,
  reason?: string,
) => {
  return apiFetch(`/orders/${orderId}/items/${itemId}/cancel`, {
    method: "PUT",
    body: JSON.stringify({ reason }),
  });
};

/**
 * Submits a return or exchange request for an item in a delivered order.
 * @param params - { orderId, productId, type, reason, details }
 */
export const requestOrderReturn = async (params: {
  orderId: string;
  productId?: string | null;
  type?: "Return" | "Exchange";
  reason: string;
  details?: string;
}) => {
  return apiFetch("/returns/request", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
};

export interface OrderFeeItemLike {
  itemStatus?: string;
  price?: number;
  quantity?: number;
  gstPercent?: number;
}

export interface OrderFeeLike {
  orderStatus?: string;
  orderItems?: OrderFeeItemLike[];
  itemsPrice?: number;
  discountPrice?: number;
  shippingPrice?: number;
  platformFee?: number | null;
  taxPrice?: number;
  totalPrice?: number;
}

/**
 * Resolves effective fee breakdown for both modern and legacy orders.
 * Pre-Nov-26 orders stored platformFee inside order.taxPrice with platformFee unset.
 */
export const resolveOrderFeeBreakdown = (order?: OrderFeeLike | null) => {
  const items = Array.isArray(order?.orderItems) ? order.orderItems : [];
  const activeItems = items.filter((item) => item?.itemStatus !== "Cancelled");
  const isFullyCancelled =
    order?.orderStatus === "Cancelled" ||
    (items.length > 0 && activeItems.length === 0);

  const hasExplicitPlatformFee =
    order?.platformFee !== undefined && order?.platformFee !== null;
  const rawTaxPrice = Number(order?.taxPrice || 0);
  const allItemsZeroGst = items.every(
    (item) => !(Number(item?.gstPercent) > 0),
  );

  const activeItemsSum = activeItems.reduce(
    (sum, item) =>
      sum + (Number(item?.price) || 0) * (Number(item?.quantity) || 1),
    0,
  );
  const shippingPrice = Number(order?.shippingPrice || 0);
  const discountPrice = Number(order?.discountPrice || 0);
  const totalPrice = Number(order?.totalPrice ?? 0);
  const storedItemsSum = Number(order?.itemsPrice || 0) || activeItemsSum;

  const residualAgainstActive =
    totalPrice - (activeItemsSum + shippingPrice - discountPrice);
  const residualAgainstStored =
    totalPrice - (storedItemsSum + shippingPrice - discountPrice);
  const residualAgainstNetStored =
    totalPrice - (Number(order?.itemsPrice || 0) + shippingPrice);
  const residualZeroNetItems = totalPrice - shippingPrice;

  const isLegacyTaxAsPlatformFee =
    !hasExplicitPlatformFee &&
    rawTaxPrice > 0 &&
    allItemsZeroGst &&
    (isFullyCancelled ||
      Math.abs(residualAgainstActive - rawTaxPrice) < 0.05 ||
      Math.abs(residualAgainstStored - rawTaxPrice) < 0.05 ||
      Math.abs(residualAgainstNetStored - rawTaxPrice) < 0.05 ||
      Math.abs(residualZeroNetItems - rawTaxPrice) < 0.05);

  const shippingAmount = isFullyCancelled ? 0 : shippingPrice;
  const discountAmount = isFullyCancelled ? 0 : discountPrice;
  const platformFeeAmount = isFullyCancelled
    ? 0
    : isLegacyTaxAsPlatformFee
      ? rawTaxPrice
      : Number(order?.platformFee || 0);
  const taxAmount =
    isFullyCancelled || isLegacyTaxAsPlatformFee ? 0 : rawTaxPrice;
  const totalPayableAmount = isFullyCancelled ? 0 : totalPrice;

  const hasExplicitItemsPrice =
    order?.itemsPrice !== undefined && order?.itemsPrice !== null;
  const subtotalAmount = isFullyCancelled
    ? 0
    : hasExplicitItemsPrice &&
        (Number(order?.itemsPrice) > 0 || activeItemsSum === 0)
      ? Number(order?.itemsPrice)
      : activeItems.length > 0
        ? activeItemsSum
        : Math.max(
            0,
            totalPayableAmount -
              shippingAmount -
              platformFeeAmount +
              discountAmount,
          );

  return {
    activeItems,
    activeItemsSum,
    isFullyCancelled,
    isLegacyTaxAsPlatformFee,
    subtotalAmount,
    discountAmount,
    shippingAmount,
    platformFeeAmount,
    taxAmount,
    totalPayableAmount,
  };
};
