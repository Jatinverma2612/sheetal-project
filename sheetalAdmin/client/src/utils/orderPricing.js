/**
 * Resolves effective fee breakdown for both modern and legacy orders.
 * Pre-Nov-26 orders stored platformFee inside order.taxPrice with platformFee unset.
 */
export function resolveOrderFeeBreakdown(order) {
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
        (Number(order.itemsPrice) > 0 || activeItemsSum === 0)
      ? Number(order.itemsPrice)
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
}
