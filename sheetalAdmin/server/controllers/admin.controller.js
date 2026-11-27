import User from "../models/user.model.js";
import Order from "../models/order.model.js";
import Product from "../models/product.model.js";
import Review from "../models/review.model.js";
import bcrypt from "bcryptjs";

export const changePassword = async (req, res, next) => {
  try {
    const { newPassword } = req.body;

    // Server-side validation (mirroring frontend requirements)
    if (!newPassword || newPassword.length < 8) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 8 characters long.",
      });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(newPassword, salt);

    const user = await User.findByIdAndUpdate(
      req.user._id,
      { password: hashedPassword },
      { new: true },
    );

    if (!user) {
      return res
        .status(404)
        .json({ success: false, message: "User not found." });
    }

    res
      .status(200)
      .json({ success: true, message: "Password updated successfully." });
  } catch (error) {
    next(error);
  }
};

export const getAdminDashboardStats = async (req, res, next) => {
  try {
    const { startDate, endDate } = req.query;

    const dateMatchUser = { role: "user" };
    const dateMatchOrder = {};
    const hasDateRange = startDate || endDate;

    if (hasDateRange) {
      const createdAt = {};
      if (startDate) createdAt.$gte = new Date(startDate);
      if (endDate) {
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999);
        createdAt.$lte = end;
      }
      dateMatchUser.createdAt = createdAt;
      dateMatchOrder.createdAt = createdAt;
    }

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    const todayEnd = new Date();
    todayEnd.setHours(23, 59, 59, 999);

    const [
      newUsers,
      totalOrders,
      todayOrders,
      totalProducts,
      latestUsers,
      stockData,
    ] = await Promise.all([
      User.countDocuments(dateMatchUser),
      Order.countDocuments(dateMatchOrder),
      Order.countDocuments({
        createdAt: { $gte: todayStart, $lte: todayEnd },
      }),
      Product.countDocuments(),
      User.find(dateMatchUser)
        .sort({ createdAt: -1 })
        .limit(5)
        .select("name email createdAt"),
      Product.find({ status: "Active" })
        .sort({ stock: 1 })
        .limit(4)
        .select("name stock"),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        newUsers,
        totalOrders,
        todayOrders,
        totalProducts,
        latestUsers,
        stockData,
      },
    });
  } catch (err) {
    next(err);
  }
};

export const getDashboardReportData = async (req, res, next) => {
  try {
    const period = req.query.period || "weekly";
    const { startDate, endDate, refDate } = req.query;

    const refDateObj = refDate ? new Date(refDate) : new Date();
    let periodStart;
    let periodEnd;
    let prevStart;
    let prevEnd;
    let hasPrevPeriod = false;

    if (startDate || endDate) {
      periodStart = startDate ? new Date(startDate) : new Date(0);
      periodEnd = endDate ? new Date(endDate) : new Date();
      periodEnd.setHours(23, 59, 59, 999);
      const spanMs = Math.max(periodEnd.getTime() - periodStart.getTime(), 86400000);
      prevEnd = new Date(periodStart.getTime() - 1);
      prevStart = new Date(prevEnd.getTime() - spanMs);
      hasPrevPeriod = true;
    } else if (period === "weekly") {
      periodEnd = new Date(refDateObj);
      periodEnd.setHours(23, 59, 59, 999);
      periodStart = new Date(refDateObj);
      periodStart.setDate(periodStart.getDate() - 6);
      periodStart.setHours(0, 0, 0, 0);

      prevEnd = new Date(periodStart.getTime() - 1);
      prevStart = new Date(periodStart);
      prevStart.setDate(prevStart.getDate() - 7);
      prevStart.setHours(0, 0, 0, 0);
      hasPrevPeriod = true;
    } else if (period === "monthly") {
      periodEnd = new Date(refDateObj);
      periodEnd.setHours(23, 59, 59, 999);
      periodStart = new Date(refDateObj);
      periodStart.setDate(periodStart.getDate() - 27);
      periodStart.setHours(0, 0, 0, 0);

      prevEnd = new Date(periodStart.getTime() - 1);
      prevStart = new Date(periodStart);
      prevStart.setDate(prevStart.getDate() - 28);
      prevStart.setHours(0, 0, 0, 0);
      hasPrevPeriod = true;
    } else if (period === "yearly") {
      periodEnd = new Date(refDateObj.getFullYear(), refDateObj.getMonth() + 1, 0, 23, 59, 59, 999);
      periodStart = new Date(refDateObj.getFullYear(), refDateObj.getMonth() - 11, 1, 0, 0, 0, 0);

      prevEnd = new Date(periodStart.getTime() - 1);
      prevStart = new Date(periodStart.getFullYear() - 1, periodStart.getMonth(), 1, 0, 0, 0, 0);
      hasPrevPeriod = true;
    } else {
      // overall (all-time)
      periodStart = new Date(0);
      periodEnd = new Date();
      hasPrevPeriod = false;
    }

    const periodMatch = (period !== "overall" || startDate || endDate)
      ? { createdAt: { $gte: periodStart, $lte: periodEnd } }
      : {};

    const [
      lifetimeRevenueAgg,
      totalOrdersCount,
      totalUsersCount,
      totalProductsCount,
      activeProductsCount,
      periodAgg,
      prevPeriodAgg,
      trendDataRaw,
      topProductsRaw,
      recentOrdersRaw,
      periodNewUsersCount,
      periodPurchasingCustomers,
      periodAllOrdersCount,
      newUsersRaw,
      topReviewsRaw,
    ] = await Promise.all([
      // 1. Lifetime revenue & valid orders
      Order.aggregate([
        { $match: { orderStatus: { $nin: ["Cancelled", "Returned"] } } },
        {
          $group: {
            _id: null,
            totalRevenue: { $sum: "$totalPrice" },
            validOrders: { $sum: 1 },
            totalUnitsSold: { $sum: { $sum: "$orderItems.quantity" } },
          },
        },
      ]),
      // 2. Total orders in DB
      Order.countDocuments(),
      // 3. Total registered users
      User.countDocuments({ role: "user" }),
      // 4. Total products in catalog
      Product.countDocuments(),
      // 5. Active products in catalog
      Product.countDocuments({ status: "Active" }),
      // 6. Selected period totals
      Order.aggregate([
        {
          $match: {
            ...periodMatch,
            orderStatus: { $nin: ["Cancelled", "Returned"] },
          },
        },
        {
          $group: {
            _id: null,
            revenue: { $sum: "$totalPrice" },
            sales: { $sum: 1 },
            unitsSold: { $sum: { $sum: "$orderItems.quantity" } },
          },
        },
      ]),
      // 7. Previous period totals (for growth note)
      hasPrevPeriod
        ? Order.aggregate([
            {
              $match: {
                createdAt: { $gte: prevStart, $lte: prevEnd },
                orderStatus: { $nin: ["Cancelled", "Returned"] },
              },
            },
            {
              $group: {
                _id: null,
                revenue: { $sum: "$totalPrice" },
                sales: { $sum: 1 },
              },
            },
          ])
        : Promise.resolve([]),
      // 8. Trends with Indian Timezone (+05:30)
      Order.aggregate([
        {
          $match: {
            ...periodMatch,
            orderStatus: { $nin: ["Cancelled", "Returned"] },
          },
        },
        {
          $group: {
            _id: {
              $dateToString: {
                format: period === "yearly" ? "%Y-%m" : "%Y-%m-%d",
                date: "$createdAt",
                timezone: "+05:30",
              },
            },
            sales: { $sum: 1 },
            revenue: { $sum: "$totalPrice" },
            unitsSold: { $sum: { $sum: "$orderItems.quantity" } },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      // 9. Top selling products (up to 20 items)
      Order.aggregate([
        {
          $match: {
            ...periodMatch,
            orderStatus: { $nin: ["Cancelled", "Returned"] },
          },
        },
        { $unwind: "$orderItems" },
        { $match: { "orderItems.product": { $ne: null } } },
        {
          $group: {
            _id: "$orderItems.product",
            name: { $first: "$orderItems.name" },
            image: { $first: "$orderItems.image" },
            unitsSold: { $sum: "$orderItems.quantity" },
            totalRevenue: {
              $sum: { $multiply: ["$orderItems.quantity", "$orderItems.price"] },
            },
          },
        },
        { $sort: { unitsSold: -1, totalRevenue: -1 } },
        { $limit: 20 },
        {
          $lookup: {
            from: Product.collection.name,
            localField: "_id",
            foreignField: "_id",
            as: "productDoc",
          },
        },
        {
          $project: {
            _id: 0,
            productId: "$_id",
            name: {
              $ifNull: [{ $arrayElemAt: ["$productDoc.name", 0] }, "$name"],
            },
            image: 1,
            unitsSold: 1,
            totalRevenue: { $round: ["$totalRevenue", 2] },
          },
        },
      ]),
      // 10. Recent Orders (up to 50 orders)
      Order.find(period === "overall" ? {} : periodMatch)
        .sort({ createdAt: -1 })
        .limit(50)
        .populate("user", "name email phone")
        .lean(),
      // 11. New users registered in this period
      User.countDocuments({ role: "user", ...periodMatch }),
      // 12. Purchasing unique customers in this period
      Order.distinct("user", {
        ...periodMatch,
        orderStatus: { $nin: ["Cancelled", "Returned"] },
      }),
      // 13. All orders placed in this period (gross)
      Order.countDocuments(periodMatch),
      // 14. Detailed new users registered in this period (up to 100)
      User.find({ role: "user", ...periodMatch })
        .sort({ createdAt: -1 })
        .limit(100)
        .select("name email phone createdAt")
        .lean(),
      // 15. Top approved customer reviews (up to 20)
      Review.find({ isApproved: true })
        .sort({ rating: -1, createdAt: -1 })
        .limit(20)
        .populate("product", "name")
        .populate("user", "name email phone")
        .lean(),
    ]);

    // Fill daily gaps for weekly/monthly views in IST
    let trendList = [];
    if (period === "weekly" || period === "monthly") {
      const dateMap = new Map(trendDataRaw.map((d) => [d._id, d]));
      const curr = new Date(periodStart);
      while (curr <= periodEnd) {
        const istDateKey = curr.toLocaleDateString("en-CA", {
          timeZone: "Asia/Kolkata",
        });
        const found = dateMap.get(istDateKey);
        trendList.push({
          date: istDateKey,
          sales: found ? found.sales : 0,
          revenue: found ? Math.round(found.revenue * 100) / 100 : 0,
          unitsSold: found ? found.unitsSold : 0,
        });
        curr.setDate(curr.getDate() + 1);
      }
    } else {
      trendList = trendDataRaw.map((d) => ({
        date: d._id,
        sales: d.sales || 0,
        revenue: Math.round((d.revenue || 0) * 100) / 100,
        unitsSold: d.unitsSold || 0,
      }));
    }

    // Format recent orders cleanly
    const recentOrders = (recentOrdersRaw || []).map((order) => {
      const customerName =
        order.user?.name ||
        order.shippingAddress?.fullName ||
        "Guest Customer";
      const customerEmail =
        order.user?.email ||
        "N/A";
      const customerPhone =
        order.shippingAddress?.phoneNumber ||
        order.user?.phone ||
        "N/A";
      const dateIST = new Date(order.createdAt).toLocaleDateString("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "numeric",
        month: "short",
        year: "numeric",
      });
      return {
        orderId: `#${order._id.toString().slice(-8).toUpperCase()}`,
        fullOrderId: order._id.toString(),
        customerName,
        customerEmail,
        customerPhone,
        itemsCount: (order.orderItems || []).reduce(
          (sum, item) => sum + (item.quantity || 1),
          0,
        ),
        totalAmount: Math.round((order.totalPrice || 0) * 100) / 100,
        orderStatus: order.orderStatus || "Processing",
        paymentMethod:
          order.paymentInfo?.method ||
          order.paymentInfo?.displayMethod ||
          "Online",
        orderDate: dateIST,
        createdAt: order.createdAt,
      };
    });

    // Format new users registered in this period cleanly
    const newUsersList = (newUsersRaw || []).map((user) => ({
      userId: user._id.toString(),
      name: user.name || "Customer",
      email: user.email || "N/A",
      phone: user.phone || "N/A",
      joinedDate: new Date(user.createdAt).toLocaleDateString("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      }),
      createdAt: user.createdAt,
    }));

    // Format top approved customer reviews cleanly
    const topReviews = (topReviewsRaw || []).map((review) => ({
      reviewId: review._id.toString(),
      customerName:
        review.userName ||
        review.user?.name ||
        "Customer",
      productName: review.product?.name || "Catalog Product",
      rating: review.rating || 5,
      comment: (review.comment || "").trim() || "-",
      reviewDate: new Date(review.createdAt).toLocaleDateString("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "numeric",
        month: "short",
        year: "numeric",
      }),
      isApproved: review.isApproved,
      createdAt: review.createdAt,
    }));

    const lifetimeRevenue =
      Math.round((lifetimeRevenueAgg[0]?.totalRevenue || 0) * 100) / 100;
    const lifetimeValidOrders = lifetimeRevenueAgg[0]?.validOrders || 0;
    const lifetimeUnits = lifetimeRevenueAgg[0]?.totalUnitsSold || 0;

    const periodRevenue =
      Math.round((periodAgg[0]?.revenue || 0) * 100) / 100;
    const periodOrders = periodAgg[0]?.sales || 0;
    const periodUnits = periodAgg[0]?.unitsSold || 0;
    const averageOrderValue =
      periodOrders > 0
        ? Math.round((periodRevenue / periodOrders) * 100) / 100
        : 0;

    const prevRevenue = prevPeriodAgg[0]?.revenue || 0;
    const prevOrders = prevPeriodAgg[0]?.sales || 0;

    const revenueGrowth =
      prevRevenue > 0
        ? Math.round(((periodRevenue - prevRevenue) / prevRevenue) * 1000) / 10
        : periodRevenue > 0
          ? 100
          : 0;
    const ordersGrowth =
      prevOrders > 0
        ? Math.round(((periodOrders - prevOrders) / prevOrders) * 1000) / 10
        : periodOrders > 0
          ? 100
          : 0;

    return res.status(200).json({
      success: true,
      data: {
        lifetime: {
          totalRevenue: lifetimeRevenue,
          totalOrders: lifetimeValidOrders,
          allOrdersCount: totalOrdersCount,
          totalUnitsSold: lifetimeUnits,
          totalUsers: totalUsersCount,
          totalProducts: totalProductsCount,
          activeProducts: activeProductsCount,
        },
        period: {
          period,
          startDate: periodStart,
          endDate: periodEnd,
          revenue: periodRevenue,
          orders: periodOrders,
          allOrdersCount: periodAllOrdersCount,
          unitsSold: periodUnits,
          averageOrderValue,
          newUsers: periodNewUsersCount,
          purchasingCustomers: (periodPurchasingCustomers || []).length,
          growth: {
            revenueGrowth,
            ordersGrowth,
            previousRevenue: prevRevenue,
            previousOrders: prevOrders,
          },
        },
        trends: trendList,
        topSellingProducts: topProductsRaw,
        recentOrders,
        newUsersList,
        topReviews,
      },
    });
  } catch (err) {
    next(err);
  }
};
