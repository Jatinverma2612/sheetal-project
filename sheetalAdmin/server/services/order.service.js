import Order from "../models/order.model.js";
import Coupon from "../models/coupon.model.js";
import Product from "../models/product.model.js";
import User from "../models/user.model.js";
import Cart from "../models/cart.model.js";
import Review from "../models/review.model.js";
import Settings from "../models/settings.model.js";
import ErrorResponse from "../utils/ErrorResponse.js";
import { createShiprocketOrder } from "./shiprocket.service.js";
import { sendOrderConfirmationEmail, sendOrderStatusUpdateEmail } from "./order.email.service.js";
import { completeAbandonedCartFlow } from "./abandonedCart.service.js";
import {
  confirmCouponUsageForOrder,
  validateCouponPaymentMethod,
} from "./coupon.service.js";
import { redeemAbandonedCartCoupon } from "./abandonedcartcoupon.service.js";

const normalizeOrderStats = (orderStats = {}) => {
  if (
    !orderStats ||
    typeof orderStats !== "object" ||
    Array.isArray(orderStats)
  ) {
    return { totalOrders: 0, totalRevenue: 0 };
  }

  return {
    totalOrders: Number(orderStats.totalOrders) || 0,
    totalRevenue: Number(orderStats.totalRevenue) || 0,
  };
};

const normalizeAddress = (address = {}) => ({
  fullName: String(address?.fullName || "").trim(),
  phoneNumber: String(address?.phoneNumber || "").trim(),
  addressLine1: String(address?.addressLine1 || "").trim(),
  city: String(address?.city || "").trim(),
  state: String(address?.state || "").trim(),
  postalCode: String(address?.postalCode || "").trim(),
  country: String(address?.country || "India").trim() || "India",
});

const ensureAddress = (address, label) => {
  const normalized = normalizeAddress(address);
  const requiredFields = [
    "fullName",
    "phoneNumber",
    "addressLine1",
    "city",
    "state",
    "postalCode",
  ];

  for (const field of requiredFields) {
    if (!normalized[field]) {
      throw ErrorResponse(`${label}.${field} is required`, 400);
    }
  }

  return normalized;
};

const normalizeItemQuantity = (quantity) => {
  const parsed = Number(quantity);
  return Number.isFinite(parsed) ? Math.max(0, Math.floor(parsed)) : 0;
};

const getProductVariantForOrderItem = (product, item) => {
  if (
    !product ||
    !Array.isArray(product.variants) ||
    product.variants.length === 0
  ) {
    return null;
  }

  const requestedVariantId = String(
    item?.variantId || item?.variant?._id || item?._id || "",
  ).trim();

  // 1. Exact match by Variant ID
  if (requestedVariantId) {
    const byId = product.variants.find(
      (variant) => String(variant?._id || "").trim() === requestedVariantId,
    );
    if (byId) return byId;
  }

  const requestedSku = String(item?.variant?.v_sku || "")
    .trim()
    .toUpperCase();
  const requestedColor = String(item?.variant?.color || "")
    .trim()
    .toLowerCase();
  const requestedSize = String(item?.variant?.size || "")
    .trim()
    .toLowerCase();

  // 2. Exact match by variant v_sku (only if variant has a non-empty v_sku)
  if (requestedSku) {
    const bySku = product.variants.find((variant) => {
      const vSku = String(variant?.v_sku || "").trim().toUpperCase();
      return vSku && vSku === requestedSku;
    });
    if (bySku) return bySku;
  }

  // 3. Match by Color (support ObjectId string, populated colorId.name, or color.name)
  if (requestedColor) {
    const byColor = product.variants.find((variant) => {
      const colorName = String(variant?.color?.name || variant?.color || "")
        .trim()
        .toLowerCase();
      if (colorName && colorName === requestedColor) return true;

      if (variant?.colorId && typeof variant.colorId === "object") {
        const cIdName = String(variant.colorId.name || "")
          .trim()
          .toLowerCase();
        if (cIdName && cIdName === requestedColor) return true;
      }

      const cIdStr = String(variant?.colorId?._id || variant?.colorId || "")
        .trim()
        .toLowerCase();
      if (cIdStr && cIdStr === requestedColor) return true;

      return false;
    });
    if (byColor) return byColor;
  }

  // 4. Fallback to size: Prefer variants that have positive stock for the requested size!
  if (requestedSize) {
    const inStockVariant = product.variants.find(
      (variant) =>
        Array.isArray(variant?.sizes) &&
        variant.sizes.some((size) => {
          const sName = String(size?.name || "").trim().toLowerCase();
          return sName === requestedSize && Number(size?.stock) > 0;
        }),
    );
    if (inStockVariant) return inStockVariant;

    const anySizeVariant = product.variants.find(
      (variant) =>
        Array.isArray(variant?.sizes) &&
        variant.sizes.some((size) => {
          const sName = String(size?.name || "").trim().toLowerCase();
          return sName === requestedSize;
        }),
    );
    if (anySizeVariant) return anySizeVariant;
  }

  return null;
};

const getVariantSizeForOrderItem = (variant, item) => {
  if (!variant || !Array.isArray(variant.sizes) || variant.sizes.length === 0) {
    return null;
  }

  const requestedSize = String(item?.variant?.size || "")
    .trim()
    .toLowerCase();
  if (!requestedSize) {
    return variant.sizes[0] || null;
  }

  return (
    variant.sizes.find(
      (size) =>
        String(size?.name || "")
          .trim()
          .toLowerCase() === requestedSize,
    ) || null
  );
};

const getAvailableStockForOrderItem = (product, item) => {
  const variant = getProductVariantForOrderItem(product, item);
  const size = getVariantSizeForOrderItem(variant, item);

  if (variant && size) {
    return Number(size.stock) || 0;
  }

  return Number(product?.stock) || 0;
};

const buildInventoryError = (product, item, availableStock) => {
  return ErrorResponse(`This item only has ${availableStock} left.`, 400);
};

const resolveCouponForCheckout = async (couponId, couponCode) => {
  if (couponId) {
    return Coupon.findById(couponId);
  }
  if (couponCode) {
    return Coupon.findOne({ code: String(couponCode).toUpperCase() });
  }
  return null;
};

export const validateInventoryForOrderItems = async (orderItems = []) => {
  for (const item of orderItems) {
    const quantity = normalizeItemQuantity(item?.quantity);
    if (quantity <= 0) {
      throw ErrorResponse("Invalid order quantity", 400);
    }

    const product = await Product.findById(item.product)
      .populate("variants.colorId")
      .lean();
    if (!product) {
      throw ErrorResponse(`Product not found: ${item.product}`, 404);
    }

    const availableStock = getAvailableStockForOrderItem(product, item);
    if (availableStock < quantity) {
      throw buildInventoryError(product, item, availableStock);
    }
  }
};

export const applyOrderInventoryAdjustments = async (orderItems = []) => {
  const appliedItems = [];

  try {
    for (const item of orderItems) {
      const quantity = normalizeItemQuantity(item?.quantity);
      if (quantity <= 0) {
        throw ErrorResponse("Invalid order quantity", 400);
      }

      const product = await Product.findById(item.product).populate(
        "variants.colorId",
      );
      if (!product) {
        throw ErrorResponse(`Product not found: ${item.product}`, 404);
      }

      const availableStock = getAvailableStockForOrderItem(product, item);
      const variant = getProductVariantForOrderItem(product, item);
      const size = getVariantSizeForOrderItem(variant, item);

      if (variant && size) {
        if (availableStock < quantity) {
          throw buildInventoryError(product, item, availableStock);
        }
        size.stock = Math.max(0, (Number(size.stock) || 0) - quantity);
      } else {
        const prodStock = Number(product.stock) || 0;
        if (prodStock < quantity) {
          throw buildInventoryError(product, item, prodStock);
        }
      }

      product.stock = Math.max(0, (Number(product.stock) || 0) - quantity);
      const orderStats = normalizeOrderStats(product.orderStats);
      product.orderStats = {
        totalOrders: orderStats.totalOrders + quantity,
        totalRevenue:
          orderStats.totalRevenue + quantity * (Number(item.price) || 0),
      };

      await product.save();
      appliedItems.push(item);
    }
  } catch (error) {
    if (appliedItems.length > 0) {
      await revertOrderInventoryAdjustments(appliedItems);
    }
    throw error;
  }
};

export const revertOrderInventoryAdjustments = async (orderItems = []) => {
  for (const item of orderItems) {
    const product = await Product.findById(item.product).populate(
      "variants.colorId",
    );
    if (!product) continue;

    const orderStats = normalizeOrderStats(product.orderStats);
    const quantity = normalizeItemQuantity(item?.quantity);
    const variant = getProductVariantForOrderItem(product, item);
    const size = getVariantSizeForOrderItem(variant, item);

    if (variant && size) {
      size.stock = (Number(size.stock) || 0) + quantity;
    }

    product.stock += quantity;
    product.orderStats = {
      totalOrders: Math.max(0, orderStats.totalOrders - quantity),
      totalRevenue: Math.max(
        0,
        orderStats.totalRevenue - quantity * (Number(item.price) || 0),
      ),
    };
    await product.save();
  }
};

const resolveOrderUser = async (data, requester) => {
  if (!requester?._id) {
    throw ErrorResponse("User not found", 404);
  }

  const isAdminOrder = data?.isCreatedByAdmin && requester.role === "admin";
  if (!isAdminOrder) {
    return requester._id;
  }

  if (data?.customerId) {
    const customer = await User.findById(data.customerId).select("_id");
    if (!customer) {
      throw ErrorResponse("Customer not found for manual order", 404);
    }
    return customer._id;
  }

  const normalizedEmail =
    typeof data.userEmail === "string"
      ? data.userEmail.trim().toLowerCase()
      : "";
  const normalizedPhone =
    typeof data?.shippingAddress?.phoneNumber === "string"
      ? data.shippingAddress.phoneNumber.trim()
      : "";

  const lookup = normalizedEmail
    ? { email: normalizedEmail }
    : normalizedPhone
      ? { phoneNumber: normalizedPhone }
      : null;

  if (!lookup) {
    throw ErrorResponse(
      "Existing customer email or phone number is required",
      400,
    );
  }

  const customer = await User.findOne(lookup).select("_id");
  if (!customer) {
    throw ErrorResponse("Customer not found for manual order", 404);
  }

  return customer._id;
};

// --- CREATE NEW ORDER ---
export const createOrderService = async (data, requester) => {
  const {
    orderItems,
    shippingAddress,
    billingAddress,
    paymentInfo,
    buyNowItems = [],
    cartItems = [],
    recoverySource = null,
    recoveryStage = null,
    recoveryCartId = null,
    recoveryCycleId = null,
  } = data;
  const userId = await resolveOrderUser(data, requester);

  const isBuyNow = Array.isArray(buyNowItems) && buyNowItems.length > 0;

  if (!Array.isArray(orderItems) || orderItems.length === 0) {
    throw ErrorResponse("At least one order item is required", 400);
  }

  const normalizedShippingAddress = ensureAddress(
    shippingAddress,
    "shippingAddress",
  );
  const normalizedBillingAddress = billingAddress
    ? ensureAddress(billingAddress, "billingAddress")
    : { ...normalizedShippingAddress };

  const coupon = await resolveCouponForCheckout(data.couponId, data.couponCode);
  const paymentMethodCheck = validateCouponPaymentMethod(
    coupon,
    paymentInfo?.method === "COD" ? "COD" : "Prepaid",
  );
  if (!paymentMethodCheck.valid) {
    throw ErrorResponse(paymentMethodCheck.message, 400);
  }

  // 1. Parallel pre-checks and data fetching
  const [user, abandonedCartCouponRecordId, existingCart] = await Promise.all([
    User.findById(userId).lean(),
    !isBuyNow
      ? Cart.findOne({ user: userId })
          .lean()
          .then((cart) => cart?.appliedAbandonedCoupon?.couponRecordId ?? null)
      : Promise.resolve(null),
    !isBuyNow ? Cart.findOne({ user: userId }).lean() : Promise.resolve(null),
  ]);

  if (!user) throw ErrorResponse("User not found", 404);

  await validateInventoryForOrderItems(orderItems);

  // 2. Stock check and update
  await applyOrderInventoryAdjustments(orderItems);

  const wasCartAbandoned = existingCart?.abandonmentStatus === "abandoned";
  const finalRecoverySource = recoverySource || (wasCartAbandoned ? "organic" : null);
  const finalRecoveryStage = recoveryStage ? Number(recoveryStage) : (wasCartAbandoned ? 1 : null);
  const finalRecoveryCartId = recoveryCartId || (wasCartAbandoned ? String(existingCart._id) : null);
  const finalRecoveryCycleId = recoveryCycleId || (wasCartAbandoned ? existingCart.abandonmentCycleId : null);
  const finalRecoveredAt = finalRecoverySource ? new Date() : null;

  // 3. Resolve and snapshot GST percent and HSN code for each order item
  const settings = await Settings.findOne().lean();
  const globalTax = Number(settings?.taxPercentage || 0);
  const globalHsn = String(settings?.globalHsnCode || "");

  const enrichedOrderItems = await Promise.all(
    orderItems.map(async (item) => {
      let gstPercent =
        item.gstPercent !== undefined &&
        item.gstPercent !== null &&
        !isNaN(Number(item.gstPercent)) &&
        Number(item.gstPercent) > 0
          ? Number(item.gstPercent)
          : null;
      let hsnCode = item.hsnCode ? String(item.hsnCode).trim() : "";

      if (gstPercent === null || !hsnCode) {
        const prod = await Product.findById(item.product)
          .populate("category", "gstPercent hsnCode noGst")
          .lean();

        if (prod) {
          if (gstPercent === null) {
            if (prod.category?.noGst) {
              gstPercent = 0;
            } else if (
              prod.gstPercent !== undefined &&
              prod.gstPercent !== null &&
              Number(prod.gstPercent) > 0
            ) {
              gstPercent = Number(prod.gstPercent);
            } else if (
              prod.category?.gstPercent !== undefined &&
              prod.category?.gstPercent !== null &&
              Number(prod.category.gstPercent) > 0
            ) {
              gstPercent = Number(prod.category.gstPercent);
            } else {
              gstPercent = globalTax;
            }
          }

          if (!hsnCode) {
            hsnCode = String(prod.category?.hsnCode || globalHsn || "");
          }
        } else {
          if (gstPercent === null) gstPercent = globalTax;
          if (!hsnCode) hsnCode = globalHsn;
        }
      }

      return {
        ...item,
        gstPercent: Number(gstPercent ?? 0),
        hsnCode: hsnCode || "",
      };
    }),
  );

  const grossItemsPrice =
    data.itemsPrice ||
    enrichedOrderItems.reduce(
      (acc, it) => acc + (Number(it.price) || 0) * (Number(it.quantity) || 1),
      0,
    );
  const discountPrice = Number(data.discountPrice) || 0;
  const netItemsPrice = Math.max(0, grossItemsPrice - discountPrice);
  const discountRatio = grossItemsPrice > 0 ? netItemsPrice / grossItemsPrice : 1;

  let calculatedTaxPrice = 0;
  enrichedOrderItems.forEach((it) => {
    const rate = Number(it.gstPercent || 0);
    if (rate > 0) {
      const netLine =
        (Number(it.price) || 0) * (Number(it.quantity) || 1) * discountRatio;
      const excl = netLine / (1 + rate / 100);
      calculatedTaxPrice += netLine - excl;
    }
  });
  calculatedTaxPrice = Math.round(calculatedTaxPrice * 100) / 100;

  // 4. Build order document
  const finalOrderData = {
    user: userId,
    orderItems: enrichedOrderItems,
    shippingAddress: normalizedShippingAddress,
    billingAddress: normalizedBillingAddress,
    paymentInfo: {
      id: paymentInfo?.id || `manual_${Date.now()}`,
      status: paymentInfo?.status || "Pending",
      method: paymentInfo?.method || "COD",
      displayMethod:
        paymentInfo?.displayMethod ||
        (paymentInfo?.method === "COD" ? "Cash on Delivery" : "Online"),
    },
    couponId: data.couponId || null,
    couponCode: data.couponCode || "",
    discountPrice: discountPrice,
    itemsPrice: grossItemsPrice,
    platformFee: Number(data.platformFee) || 0,
    taxPrice: calculatedTaxPrice,
    shippingPrice: data.shippingPrice || 0,
    totalPrice: data.totalPrice || 0,
    recoverySource: finalRecoverySource,
    recoveryStage: finalRecoveryStage,
    recoveryCartId: finalRecoveryCartId,
    recoveryCycleId: finalRecoveryCycleId,
    recoveredAt: finalRecoveredAt,
    purchaseSource: isBuyNow ? "buyNow" : "cart",
    inventoryAdjusted: true,
    orderStatus: "Processing",
    paidAt: paymentInfo?.method === "Online" ? Date.now() : null,
  };

  // 4. Persist Order
  let order;
  try {
    order = await Order.create(finalOrderData);
  } catch (error) {
    await revertOrderInventoryAdjustments(orderItems);
    throw error;
  }

  // 5. Background / Non-blocking tasks
  setImmediate(async () => {
    try {
      // 5a. Push order reference into user
      await User.findByIdAndUpdate(userId, {
        $push: { orders: order._id },
      }).catch((err) =>
        console.error("[Background] User Update Error:", err.message),
      );

      // 5b. Handle Coupon & Cart
      if (order.paymentInfo?.method === "COD") {
        if (abandonedCartCouponRecordId) {
          await redeemAbandonedCartCoupon({
            couponRecordId: abandonedCartCouponRecordId,
            orderId: order._id,
          }).catch((err) =>
            console.error("[Background] Coupon Redeem Error:", err.message),
          );
        } else if (order.couponCode) {
          await confirmCouponUsageForOrder(order).catch((err) =>
            console.error("[Background] Coupon Confirm Error:", err.message),
          );
        }

        if (!isBuyNow) {
          await Cart.findOneAndUpdate(
            { user: userId },
            { $set: { items: [] } },
          ).catch((err) =>
            console.error("[Background] Cart Clear Error:", err.message),
          );
        }
      }

      // 5c. Shiprocket Integration
      if (
        order.paymentInfo?.method === "COD" ||
        order.paymentInfo?.status === "Paid"
      ) {
        try {
          const { shiprocketOrderId, shipmentId } = await createShiprocketOrder(
            order,
            user,
          );
          await Order.findByIdAndUpdate(order._id, {
            shiprocketOrderId,
            shipmentId,
          });
        } catch (srError) {
          console.error(
            `[Background] Shiprocket Error for order ${order._id}:`,
            srError.message,
          );
        }
      }

      // 5d. Abandoned Cart Flow Completion
      await completeAbandonedCartFlow({ userId, order }).catch((err) =>
        console.error("[Background] Abandoned Cart Flow Error:", err.message),
      );

      // 5e. Order Confirmation Email
      await sendOrderConfirmationEmail({ order, user }).catch((err) =>
        console.error("[Background] Email Error:", err.message),
      );
    } catch (bgError) {
      console.error("[Order Background Task Critical Failure]:", bgError);
    }
  });

  return order;
};

// --- UPDATE ORDER STATUS (Admin Only) ---
const TERMINAL_ITEM_STATUSES = new Set(["Delivered", "Returned", "Cancelled"]);
const VALID_ITEM_STATUSES = new Set([
  "Processing",
  "Shipped",
  "Delivered",
  "Returned",
  "Exchanged",
  "Cancelled",
]);

export const updateOrderStatusService = async (
  orderId,
  status,
  trackingData = {},
) => {
  const order = await Order.findById(orderId);
  if (!order) throw ErrorResponse("Order not found", 404);

  const oldStatus = order.orderStatus;

  if (oldStatus === "Delivered" && status === "Delivered") {
    // If already delivered, update tracking information if provided and return without error
    if (trackingData.trackingId) order.trackingId = trackingData.trackingId;
    if (trackingData.courierPartner)
      order.courierPartner = trackingData.courierPartner;
    if (trackingData.trackingId || trackingData.courierPartner) {
      await order.save();
    }
    return order;
  }

  if (status === "Cancelled" || status === "Returned") {
    if (order.inventoryAdjusted) {
      const itemsToRevert = order.orderItems.filter(
        (item) => item.inventoryAdjusted !== false,
      );
      if (itemsToRevert.length > 0) {
        await revertOrderInventoryAdjustments(itemsToRevert);
      }
      order.inventoryAdjusted = false;
      order.orderItems.forEach((item) => {
        item.inventoryAdjusted = false;
      });
    }
    try {
      await User.findByIdAndUpdate(order.user, {
        $pull: { orders: order._id },
      });
    } catch (userUpdateErr) {
      console.error(
        `[Order] Failed to pull order ref from user ${order.user}:`,
        userUpdateErr.message,
      );
    }
  }

  order.orderStatus = status;
  if (status === "Delivered") order.deliveredAt = Date.now();
  if (trackingData.trackingId) order.trackingId = trackingData.trackingId;
  if (trackingData.courierPartner)
    order.courierPartner = trackingData.courierPartner;

  // Bulk overwrite individual item statuses if the new order status is a valid item status
  if (status !== oldStatus && VALID_ITEM_STATUSES.has(status)) {
    order.orderItems.forEach((item) => {
      item.itemStatus = status;
    });
  }

  if (status === "Cancelled") {
    order.totalPrice = 0;
  }

  await order.save();

  const populatedOrder = await Order.findById(orderId)
    .populate({
      path: "orderItems.product",
      select: "name mainImage slug gstPercent category",
      populate: {
        path: "category",
        select: "name hsnCode gstPercent",
      },
    })
    .populate("user", "name email");

  if (status !== oldStatus) {
    sendOrderStatusUpdateEmail({
      order: populatedOrder,
      user: populatedOrder.user,
      updatedStatus: status,
      trackingInfo: trackingData,
    }).catch((err) =>
      console.error("[Order] Failed to send status update email:", err.message),
    );
  }

  return populatedOrder;
};

export const updateOrderItemStatusService = async (
  orderId,
  orderItemId,
  status,
) => {
  const order = await Order.findById(orderId);
  if (!order) throw ErrorResponse("Order not found", 404);

  const orderItem =
    (order.orderItems.id && order.orderItems.id(orderItemId)) ||
    order.orderItems.find(
      (it) => it._id?.toString() === orderItemId.toString(),
    );
  if (!orderItem) throw ErrorResponse("Order item not found", 404);

  if (!VALID_ITEM_STATUSES.has(status)) {
    throw ErrorResponse(`Invalid item status: ${status}`, 400);
  }

  const oldStatus = orderItem.itemStatus || "Processing";
  if (oldStatus === status) {
    return await Order.findById(orderId)
      .populate({
        path: "orderItems.product",
        select: "name mainImage slug gstPercent category",
        populate: {
          path: "category",
          select: "name hsnCode gstPercent",
        },
      })
      .populate("user", "name email");
  }

  // Handle inventory adjustments safely
  if (status === "Cancelled" || status === "Returned") {
    if (orderItem.inventoryAdjusted) {
      await revertOrderInventoryAdjustments([orderItem]);
      orderItem.inventoryAdjusted = false;
    }
  } else if (oldStatus === "Cancelled" || oldStatus === "Returned") {
    if (!orderItem.inventoryAdjusted) {
      await applyOrderInventoryAdjustments([orderItem]);
      orderItem.inventoryAdjusted = true;
    }
  }

  orderItem.itemStatus = status;

  // Dynamically recalculate active items & prices
  const activeItems = order.orderItems.filter(
    (item) => item.itemStatus !== "Cancelled",
  );
  const activeItemsPrice = activeItems.reduce(
    (acc, item) => acc + (item.price || 0) * (item.quantity || 1),
    0,
  );
  order.itemsPrice = activeItemsPrice;

  if (activeItems.length === 0) {
    order.orderStatus = "Cancelled";
    order.totalPrice = 0;
  } else {
    const shipping = order.shippingPrice || 0;
    const fee = order.platformFee ?? order.taxPrice ?? 0;
    const discount = order.discountPrice || 0;
    order.totalPrice = Math.max(0, activeItemsPrice + shipping + fee - discount);

    // Auto-calculate main order status based on active items
    const nonCancelledStatuses = activeItems.map(
      (item) => item.itemStatus || "Processing",
    );
    const uniqueActiveStatuses = [...new Set(nonCancelledStatuses)];
    if (uniqueActiveStatuses.length === 1) {
      order.orderStatus = uniqueActiveStatuses[0];
      if (uniqueActiveStatuses[0] === "Delivered") {
        order.deliveredAt = Date.now();
      }
    }
  }

  await order.save();

  const populatedOrder = await Order.findById(orderId)
    .populate({
      path: "orderItems.product",
      select: "name mainImage slug gstPercent category",
      populate: {
        path: "category",
        select: "name hsnCode gstPercent",
      },
    })
    .populate("user", "name email");

  // Send dynamic email notification for item status change
  sendOrderStatusUpdateEmail({
    order: populatedOrder,
    user: populatedOrder.user,
    updatedItem: {
      name: orderItem.name,
      quantity: orderItem.quantity,
      price: orderItem.price,
      status: status,
    },
    updatedStatus: populatedOrder.orderStatus,
  }).catch((err) =>
    console.error("[Order] Failed to send item status email:", err.message),
  );

  return populatedOrder;
};

// --- GET MY ORDERS (User) ---
export const getMyOrdersService = async (userId) => {
  return await Order.find({ user: userId }).sort("-createdAt");
};

// --- GET SINGLE ORDER ---
export const getSingleOrderService = async (orderId, userId) => {
  const order = await Order.findById(orderId)
    .populate({
      path: "orderItems.product",
      select: "name mainImage slug gstPercent category variants",
      populate: {
        path: "category",
        select: "name hsnCode gstPercent",
      },
    })
    .populate("user", "name email")
    .lean();
  if (!order) throw ErrorResponse("Order not found", 404);

  const orderUserId =
    order.user?._id?.toString() || order.user?.toString() || null;
  if (orderUserId && orderUserId !== userId.toString()) {
    throw ErrorResponse("You are not authorised to view this order", 403);
  }

  // Add isReviewed flag and review details to each item
  const userReviews = await Review.find({ user: userId }).select(
    "product rating comment createdAt",
  );
  const reviewMap = new Map(
    userReviews
      .filter((r) => r.product)
      .map((r) => [r.product.toString(), r]),
  );

  order.orderItems.forEach((item) => {
    const prodId =
      item.product && typeof item.product === "object"
        ? item.product._id?.toString()
        : item.product?.toString();

    const review = prodId ? reviewMap.get(prodId) : null;
    item.isReviewed = !!review;
    if (review) {
      item.review = {
        rating: review.rating,
        comment: review.comment,
        createdAt: review.createdAt,
      };
    }
  });

  return order;
};

export const getSingleOrderAdminService = async (orderId) => {
  const order = await Order.findById(orderId)
    .populate({
      path: "orderItems.product",
      select: "name mainImage slug gstPercent category variants",
      populate: {
        path: "category",
        select: "name hsnCode gstPercent",
      },
    })
    .populate("user", "name email");

  if (!order) {
    throw ErrorResponse("Order not found", 404);
  }

  return order;
};

// --- GET ALL ORDERS ---
export const getAllOrdersService = async (queryStr, userId = null) => {
  const page = parseInt(queryStr.page) || 1;
  const limit = parseInt(queryStr.limit) || 10;
  const skip = (page - 1) * limit;

  let filter = {};
  if (userId) filter.user = userId;
  if (queryStr.status) filter.orderStatus = queryStr.status;

  if (queryStr.startDate || queryStr.endDate) {
    filter.createdAt = {};
    if (queryStr.startDate) {
      const start = new Date(queryStr.startDate);
      start.setHours(0, 0, 0, 0);
      filter.createdAt.$gte = start;
    }
    if (queryStr.endDate) {
      const end = new Date(queryStr.endDate);
      end.setHours(23, 59, 59, 999);
      filter.createdAt.$lte = end;
    }
  }

  const orders = await Order.find(filter)
    .populate("user", "name email")
    .sort("-createdAt")
    .skip(skip)
    .limit(limit)
    .lean();

  if (userId) {
    const userReviews = await Review.find({ user: userId }).select("product");
    const reviewedProductIds = new Set(
      userReviews.filter((r) => r.product).map((r) => r.product.toString()),
    );

    orders.forEach((order) => {
      order.orderItems.forEach((item) => {
        const prodId =
          item.product && typeof item.product === "object"
            ? item.product._id?.toString()
            : item.product?.toString();
        item.isReviewed = prodId ? reviewedProductIds.has(prodId) : false;
      });
    });
  }

  const totalOrders = await Order.countDocuments(filter);

  return {
    orders,
    totalOrders,
    currentPage: page,
    totalPages: Math.ceil(totalOrders / limit),
    hasNextPage: page * limit < totalOrders,
    hasPrevPage: page > 1,
  };
};
