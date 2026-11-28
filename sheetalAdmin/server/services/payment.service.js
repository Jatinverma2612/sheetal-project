import razorpay from "../config/razorpay.js";
import crypto from "crypto";
import ErrorResponse from "../utils/ErrorResponse.js";
import Order from "../models/order.model.js";
import Product from "../models/product.model.js";
import Coupon from "../models/coupon.model.js";
import Cart from "../models/cart.model.js";
import User from "../models/user.model.js";
import Settings from "../models/settings.model.js";
import { createShiprocketOrder } from "./shiprocket.service.js";
import { sendOrderConfirmationEmail } from "./order.email.service.js";
import { completeAbandonedCartFlow } from "./abandonedCart.service.js";
import {
  confirmCouponUsageForOrder,
  validateCouponPaymentMethod,
} from "./coupon.service.js";
import {
  applyOrderInventoryAdjustments,
  revertOrderInventoryAdjustments,
  validateInventoryForOrderItems,
} from "./order.service.js";

const normalizePaymentDisplayMethod = (method) => {
  const normalizedMethod = String(method || "")
    .trim()
    .toLowerCase();

  switch (normalizedMethod) {
    case "card":
      return "Card";
    case "upi":
      return "UPI";
    case "netbanking":
      return "Net Banking";
    case "wallet":
      return "Wallet";
    case "emi":
      return "EMI";
    case "paylater":
      return "Pay Later";
    case "cod":
      return "Cash on Delivery";
    default:
      return normalizedMethod
        ? normalizedMethod
            .split(/[_\s-]+/)
            .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
            .join(" ")
        : "Online";
  }
};

const normalizeCheckoutAddress = (address = {}) => ({
  fullName: String(
    address?.fullName ||
      [address?.firstName, address?.lastName].filter(Boolean).join(" "),
  ).trim(),
  phoneNumber: String(address?.phoneNumber || address?.phone || "").trim(),
  addressLine1: String(address?.addressLine1 || "").trim(),
  city: String(address?.city || "").trim(),
  state: String(address?.state || "").trim(),
  postalCode: String(address?.postalCode || "").trim(),
  country: String(address?.country || "India").trim() || "India",
});

const validateCheckoutAddress = (address, label) => {
  const normalized = normalizeCheckoutAddress(address);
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

const resolveCouponForCheckout = async (couponId, couponCode) => {
  if (couponId) {
    return Coupon.findById(couponId);
  }
  if (couponCode) {
    return Coupon.findOne({ code: String(couponCode).toUpperCase() });
  }
  return null;
};

export const createPaymentLinkService = async (
  userId,
  shippingAddress,
  billingAddress,
  frontendCallbackUrl,
  buyNowItems = [],
  cartItems = [],
  couponData = {},
  recoveryData = {},
) => {
  const user = await User.findById(userId);

  if (!user) {
    throw ErrorResponse("User not found", 404);
  }

  const isBuyNow = Array.isArray(buyNowItems) && buyNowItems.length > 0;
  const cart = isBuyNow
    ? null
    : await Cart.findOne({ user: userId }).populate({
        path: "items.product",
        populate: { path: "category", select: "gstPercent hsnCode noGst" },
      });
  const sourceItems = isBuyNow
    ? buyNowItems
    : Array.isArray(cartItems) && cartItems.length > 0
      ? cartItems
      : cart?.items || [];

  if (!sourceItems || sourceItems.length === 0) {
    throw ErrorResponse(
      isBuyNow ? "No buy now item found" : "Cart is empty",
      400,
    );
  }

  const validatedShippingAddress = validateCheckoutAddress(
    shippingAddress,
    "shippingAddress",
  );
  const validatedBillingAddress = billingAddress
    ? validateCheckoutAddress(billingAddress, "billingAddress")
    : { ...validatedShippingAddress };

  const coupon = await resolveCouponForCheckout(
    couponData?.couponId,
    couponData?.couponCode,
  );
  const paymentMethodCheck = validateCouponPaymentMethod(coupon, "Prepaid");
  if (!paymentMethodCheck.valid) {
    throw ErrorResponse(paymentMethodCheck.message, 400);
  }

  // Fetch settings for tax and fees
  const settings = await Settings.findOne().lean();
  const globalTax = Number(settings?.taxPercentage || 0);
  const globalHsn = String(settings?.globalHsnCode || "");

  // 2. Calculate Total Amount
  let totalPrice = 0;
  const orderItems = [];

  for (const item of sourceItems) {
    const product = item.product || item;
    if (!product?._id) {
      throw ErrorResponse("Invalid product data in checkout items", 400);
    }

    let productPrice = 0;

    if (item.discountPrice && item.discountPrice > 0) {
      productPrice = item.discountPrice;
    } else if (item.price && item.price > 0) {
      productPrice = item.price;
    } else if (product.discountPrice && product.discountPrice > 0) {
      productPrice = product.discountPrice;
    } else if (product.price && product.price > 0) {
      productPrice = product.price;
    } else {
      productPrice = 0;
    }

    // Ensure price is a number
    productPrice = Number(productPrice);
    if (isNaN(productPrice)) {
      productPrice = 0;
    }

    const quantity = Number(item.quantity) || 0;
    if (quantity <= 0) {
      throw ErrorResponse("Invalid quantity in checkout items", 400);
    }

    if (productPrice <= 0) {
      throw ErrorResponse(
        `Invalid price for product ${product.name || product._id}`,
        400,
      );
    }

    totalPrice += productPrice * quantity;

    const productId = product._id || product;
    const dbProduct =
      product.category && typeof product.category === "object" && product.category.name
        ? product
        : await Product.findById(productId)
            .populate("category", "gstPercent hsnCode noGst")
            .lean();

    const activeProd = dbProduct || product;
    const activeCat = dbProduct?.category || product?.category;

    let itemGst = 0;
    if (activeCat?.noGst) {
      itemGst = 0;
    } else if (
      activeProd?.hasCustomGst ||
      (activeProd?.gstPercent !== undefined &&
        activeProd?.gstPercent !== null &&
        !isNaN(Number(activeProd?.gstPercent)) &&
        Number(activeProd?.gstPercent) > 0)
    ) {
      itemGst = Number(activeProd.gstPercent);
    } else if (
      activeCat?.gstPercent !== undefined &&
      activeCat?.gstPercent !== null &&
      !isNaN(Number(activeCat?.gstPercent)) &&
      Number(activeCat?.gstPercent) > 0
    ) {
      itemGst = Number(activeCat.gstPercent);
    } else {
      itemGst =
        item.gstPercent !== undefined &&
        item.gstPercent !== null &&
        !isNaN(Number(item.gstPercent))
          ? Number(item.gstPercent)
          : globalTax;
    }

    const itemHsn =
      activeProd?.hsnCode ||
      activeCat?.hsnCode ||
      item.hsnCode ||
      globalHsn ||
      "";

    orderItems.push({
      product: product._id,
      name: product.name,
      image: product.mainImage?.url || item.variantImage || "",
      price: productPrice,
      quantity,
      gstPercent: Number(itemGst) || 0,
      hsnCode: String(itemHsn || ""),
      itemStatus: "Processing",
      inventoryAdjusted: false,
      variantId: item.variantId || item.variant?._id || null,
      variant: {
        _id: item.variantId || item.variant?._id || null,
        size: item.size,
        color: item.color,
        v_sku: item.variantSku || item.variant?.v_sku || item.v_sku || "",
      },
    });
  }

  // --- Calculate Fees ---
  let shippingPrice = 0;
  let platformFee = 0;

  if (settings) {
    platformFee = settings.platformFee || 0;

    // Shipping Logic check
    const freeShippingThreshold = Number(settings.freeShippingThreshold) || 0;
    const baseShippingFee = Number(settings.shippingFee) || 0;
    const isFreeShippingCoupon =
      coupon?.offerType === "FreeShipping" ||
      couponData?.offerType === "FreeShipping";

    if (
      isFreeShippingCoupon ||
      baseShippingFee === 0 ||
      (freeShippingThreshold > 0 && totalPrice >= freeShippingThreshold)
    ) {
      shippingPrice = 0;
    } else {
      shippingPrice = baseShippingFee;
    }
  }

  const couponDiscount = Number(couponData.discountPrice) || 0;
  const grossItemsPrice = totalPrice;
  const netItemsPrice = Math.max(0, grossItemsPrice - couponDiscount);
  const discountRatio = grossItemsPrice > 0 ? netItemsPrice / grossItemsPrice : 1;

  let calculatedTaxPrice = 0;
  orderItems.forEach((it) => {
    const rate = Number(it.gstPercent || 0);
    if (rate > 0) {
      const netLine =
        (Number(it.price) || 0) * (Number(it.quantity) || 1) * discountRatio;
      const excl = netLine / (1 + rate / 100);
      calculatedTaxPrice += netLine - excl;
    }
  });
  calculatedTaxPrice = Math.round(calculatedTaxPrice * 100) / 100;

  const finalAmount =
    netItemsPrice + shippingPrice + platformFee;

  await validateInventoryForOrderItems(orderItems);

  const existingCart = !isBuyNow ? await Cart.findOne({ user: userId }).lean() : null;
  const wasCartAbandoned = existingCart?.abandonmentStatus === "abandoned";
  const finalRecoverySource = recoveryData.recoverySource || (wasCartAbandoned ? "organic" : null);
  const finalRecoveryStage = recoveryData.recoveryStage ? Number(recoveryData.recoveryStage) : (wasCartAbandoned ? 1 : null);
  const finalRecoveryCartId = recoveryData.recoveryCartId || (wasCartAbandoned ? String(existingCart._id) : null);
  const finalRecoveryCycleId = recoveryData.recoveryCycleId || (wasCartAbandoned ? existingCart.abandonmentCycleId : null);

  // 3. Create Order in Database (Pending Payment)
  const order = await Order.create({
    user: userId,
    orderItems,
    shippingAddress: validatedShippingAddress,
    billingAddress: validatedBillingAddress,
    paymentInfo: {
      id: `pay_${Date.now()}`,
      status: "Pending",
      method: "Online",
      displayMethod: "Online",
    },
    couponId: couponData.couponId || null,
    couponCode: couponData.couponCode || "",
    discountPrice: couponDiscount,
    itemsPrice: totalPrice,
    shippingPrice: shippingPrice,
    platformFee: platformFee,
    taxPrice: calculatedTaxPrice,
    totalPrice: finalAmount,
    recoverySource: finalRecoverySource,
    recoveryStage: finalRecoveryStage,
    recoveryCartId: finalRecoveryCartId,
    recoveryCycleId: finalRecoveryCycleId,
    recoveredAt: null,
    orderStatus: "Processing",
    purchaseSource: isBuyNow ? "buyNow" : "cart",
    inventoryAdjusted: false,
  });

  // Ensure minimum amount for Razorpay (100 paise = 1 INR)
  if (finalAmount < 1) {
    throw ErrorResponse("Total amount must be at least ₹1", 400);
  }

  // Validate Customer Details
  const customerName = user.name || "Customer";
  const customerEmail = user.email || "void@razorpay.com";

  // Prioritize shipping address phone, then user phone.
  let rawContact =
    shippingAddress.phoneNumber ||
    shippingAddress.phone ||
    user.phoneNumber ||
    "";

  // Sanitize contact (keep only digits)
  let customerContact = String(rawContact).replace(/\D/g, "");

  // Razorpay requires contact to be between 8 and 15 digits roughly for INR
  if (!customerContact || customerContact.length < 10) {
    throw ErrorResponse(
      "Valid 10-digit phone number is required for payment",
      400,
    );
  }

  // Auto-append +91 if user provided only 10 digits (common for India context)
  // This helps avoid "international" detection in some cases
  if (customerContact.length === 10) {
    customerContact = `+91${customerContact}`;
  } else {
    // If it already has country code, ensure it starts with + if it's missing (usually handled by replace, but here we want to ensure format)
    // Actually, Razorpay API is flexible, but E.164 prefers +, let's stick to sanitized digits if > 10 assuming user added code
    // Or if it's 12 digits (9198...), handle that too.
    if (customerContact.length === 12 && customerContact.startsWith("91")) {
      customerContact = `+${customerContact}`;
    }
  }

  // 4. Create Razorpay Payment Link
  const paymentLinkOptions = {
    amount: Math.round(finalAmount * 100), // Amount in paise
    currency: "INR",
    accept_partial: false,
    reference_id: order._id.toString(),
    description: `Payment for Order #${order._id}`,
    customer: {
      name: customerName,
      email: customerEmail,
      contact: customerContact,
    },
    notify: {
      sms: true,
      email: true,
    },
    reminder_enable: true,
    callback_url: `${frontendCallbackUrl}?order_id=${order._id}`,
    callback_method: "get",
  };

  try {
    const paymentLink = await razorpay.paymentLink.create(paymentLinkOptions);

    // Update order with payment link ID just in case
    order.paymentInfo.id = paymentLink.id;
    await order.save();

    return paymentLink;
  } catch (error) {
    // If payment link creation fails, maybe delete the order or update status
    await Order.findByIdAndDelete(order._id);
    throw ErrorResponse(error.error?.description || error.message, 500);
  }
};

/**
 * Verifies an Online (Razorpay payment link) payment after redirect.
 *
 * Razorpay appends these query params to callback_url on successful payment:
 *   razorpay_payment_link_id        — payment link ID
 *   razorpay_payment_link_reference_id — our order._id (set as reference_id)
 *   razorpay_payment_link_status    — "paid"
 *   razorpay_payment_id             — individual payment ID
 *   razorpay_signature              — HMAC-SHA256 for verification
 *
 * Signature formula (Razorpay docs):
 *   HMAC-SHA256(
 *     payment_link_id + "|" + payment_link_reference_id + "|" + payment_link_status,
 *     RAZORPAY_KEY_SECRET
 *   )
 *
 * @param {Object} params - Query params forwarded from the frontend
 * @returns {Promise<Object>} Updated order
 */
export const verifyOnlinePaymentService = async (params) => {
  const {
    razorpay_payment_link_id,
    razorpay_payment_link_reference_id,
    razorpay_payment_link_status,
    razorpay_payment_id,
    razorpay_signature,
  } = params;

  // 1. Validate all required params are present
  if (
    !razorpay_payment_link_id ||
    !razorpay_payment_link_reference_id ||
    !razorpay_payment_link_status ||
    !razorpay_payment_id
  ) {
    throw ErrorResponse("Missing payment verification parameters", 400);
  }

  // 2. Only process if status is paid
  if (razorpay_payment_link_status !== "paid") {
    throw ErrorResponse(
      `Payment not completed. Status: ${razorpay_payment_link_status}`,
      400,
    );
  }

  // 3. Verify with Razorpay API — Fetch only the essential payment link first
  let paymentLink;
  try {
    paymentLink = await razorpay.paymentLink.fetch(razorpay_payment_link_id);
  } catch (err) {
    throw ErrorResponse(
      `Failed to verify payment with Razorpay: ${err.message}`,
      500,
    );
  }

  if (!paymentLink || paymentLink.status !== "paid") {
    throw ErrorResponse(
      `Payment not confirmed by Razorpay. Status: ${paymentLink?.status}`,
      400,
    );
  }

  // 4. Confirm the reference_id matches
  const orderId = paymentLink.reference_id;
  if (!orderId) {
    throw ErrorResponse("Cannot determine order from payment link", 400);
  }

  // 5. Find the order
  const order = await Order.findById(orderId);
  if (!order) {
    throw ErrorResponse(`Order ${orderId} not found`, 404);
  }

  // 6. Idempotency
  if (order.paymentInfo?.status === "Paid") {
    return order;
  }

  let inventoryAdjustedInThisAttempt = false;
  if (!order.inventoryAdjusted) {
    await applyOrderInventoryAdjustments(order.orderItems);
    order.inventoryAdjusted = true;
    order.orderItems.forEach((item) => {
      item.inventoryAdjusted = true;
    });
    inventoryAdjustedInThisAttempt = true;
  }

  // 7. Mark order as Paid and Save immediately to release the user
  order.paymentInfo.id = razorpay_payment_id;
  order.paymentInfo.status = "Paid";
  order.paymentInfo.displayMethod = "Online"; // Default, updated in background
  order.paidAt = new Date();
  if (order.recoverySource && !order.recoveredAt) {
    order.recoveredAt = new Date();
  }

  try {
    await order.save();
  } catch (saveError) {
    if (inventoryAdjustedInThisAttempt) {
      await revertOrderInventoryAdjustments(order.orderItems);
      order.inventoryAdjusted = false;
      order.orderItems.forEach((item) => {
        item.inventoryAdjusted = false;
      });
    }
    throw saveError;
  }

  // 8. Background / Non-blocking tasks
  setImmediate(async () => {
    try {
      const orderIdStr = order._id.toString();

      // 8a. Fetch specific payment details for accurate displayMethod
      try {
        const paymentDetails =
          await razorpay.payments.fetch(razorpay_payment_id);
        if (paymentDetails?.method) {
          await Order.findByIdAndUpdate(orderIdStr, {
            "paymentInfo.displayMethod": normalizePaymentDisplayMethod(
              paymentDetails.method,
            ),
          });
        }
      } catch (payErr) {
        console.error("[Background] Payment Detail Fetch Error:", payErr.message);
      }

      // 8b. Coupon confirmation
      await confirmCouponUsageForOrder(order).catch((err) =>
        console.error("[Background] Coupon Confirm Error:", err.message),
      );

      // 8c. Clear the cart
      if (order.purchaseSource !== "buyNow") {
        await Cart.findOneAndUpdate(
          { user: order.user },
          { $set: { items: [] } },
        ).catch((err) =>
          console.error("[Background] Cart Clear Error:", err.message),
        );
      }

      // 8d. Complete abandoned cart flow
      await completeAbandonedCartFlow({ userId: order.user, order }).catch((err) =>
        console.error("[Background] Abandoned Cart Error:", err.message),
      );

      // 8e. Fetch user for email and Shiprocket
      const user = await User.findById(order.user)
        .select("name email phoneNumber")
        .lean();

      // 8f. Order confirmation email
      await sendOrderConfirmationEmail({ order, user }).catch((err) =>
        console.error("[Background] Email Error:", err.message),
      );

      // 8g. Shiprocket Integration
      if (!order.shiprocketOrderId) {
        try {
          const { shiprocketOrderId, shipmentId } = await createShiprocketOrder(
            order,
            user,
          );
          await Order.findByIdAndUpdate(orderIdStr, {
            shiprocketOrderId,
            shipmentId,
          });
        } catch (srErr) {
          console.error("[Background] Shiprocket Error:", srErr.message);
        }
      }
    } catch (bgError) {
      console.error("[PaymentVerify Background Task Failure]:", bgError);
    }
  });

  return order;
};
