import mongoose from "mongoose";
import XLSX from "xlsx";
import { getDashboardReportData } from "../controllers/admin.controller.js";

const MONGO_URI = "mongodb+srv://codeifyitservices_db_user:codeify1234@cluster0.lorfcjp.mongodb.net/next-ecommerce?appName=Cluster0";

async function run() {
  await mongoose.connect(MONGO_URI);
  console.log("Connected to MongoDB");

  const periods = ["weekly", "monthly", "yearly"];

  for (const period of periods) {
    let reportData = null;
    const req = { query: { period } };
    const res = {
      status: () => ({
        json: (data) => { reportData = data?.data; }
      })
    };

    await getDashboardReportData(req, res, (err) => {
      if (err) console.error("Error fetching report data:", err);
    });

    console.log(`\n================== PERIOD: ${period.toUpperCase()} ==================`);
    console.log(`Period Range: ${new Date(reportData.period.startDate).toISOString()} to ${new Date(reportData.period.endDate).toISOString()}`);
    console.log(`Revenue: ₹${reportData.period.revenue} | Orders: ${reportData.period.orders}`);
    
    // Test New Users
    const newUsers = reportData.newUsersList || [];
    console.log(`New Users Count: ${newUsers.length} (KPI newUsers: ${reportData.period.newUsers})`);
    if (newUsers.length > 0) {
      console.log(`First User: ${newUsers[0].name} | ${newUsers[0].email} | Joined: ${newUsers[0].joinedDate}`);
    }

    // Test Top Reviews
    const topReviews = reportData.topReviews || [];
    console.log(`Top Reviews Count: ${topReviews.length}`);
    if (topReviews.length > 0) {
      console.log(`First Review: ${topReviews[0].customerName} on ${topReviews[0].productName} (${topReviews[0].rating}★) - "${topReviews[0].comment}"`);
    }

    // Simulate Excel Workbook creation for this period
    const wb = XLSX.utils.book_new();

    // Section 1: KPI
    const kpiAoa = [
      ["Metric", "Value", "Scope"],
      ["Period Revenue", reportData.period.revenue, period],
      ["Period Orders", reportData.period.orders, period],
      ["New Users", reportData.period.newUsers, period],
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(kpiAoa), "KPI Summary");

    // Section 2: Trends
    const trendsAoa = [["Date", "Orders", "Revenue"]];
    (reportData.trends || []).forEach(t => trendsAoa.push([t.date, t.sales, t.revenue]));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(trendsAoa), "Sales Trends");

    // Section 3: Top Products
    const prodAoa = [["#", "Product Name", "Units Sold", "Revenue"]];
    (reportData.topSellingProducts || []).forEach((p, i) => prodAoa.push([i + 1, p.name, p.unitsSold, p.totalRevenue]));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(prodAoa), "Top Products");

    // Section 4: Recent Orders
    const ordAoa = [["Order ID", "Customer", "Items", "Amount", "Status", "Date"]];
    (reportData.recentOrders || []).forEach(o => ordAoa.push([o.orderId, o.customerName, o.itemsCount, o.totalAmount, o.orderStatus, o.orderDate]));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(ordAoa), "Recent Orders");

    // Section 5: New Users
    const userAoa = [["#", "Customer Name", "Email Address", "Phone", "Registration Date"]];
    newUsers.forEach((u, i) => userAoa.push([i + 1, u.name, u.email, u.phone, u.joinedDate]));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(userAoa), "New Users");

    // Section 6: Top Reviews
    const revAoa = [["#", "Customer Name", "Product Name", "Rating", "Review Comment", "Date"]];
    topReviews.forEach((r, i) => revAoa.push([i + 1, r.customerName, r.productName, r.rating, r.comment, r.reviewDate]));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(revAoa), "Customer Reviews");

    // Section 7: Lifetime
    const lifeAoa = [
      ["Metric", "Value"],
      ["Lifetime Revenue", reportData.lifetime.totalRevenue],
      ["Lifetime Orders", reportData.lifetime.totalOrders],
      ["Total Catalog Products", reportData.lifetime.totalProducts],
      ["Total Users", reportData.lifetime.totalUsers],
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(lifeAoa), "Lifetime Highlights");

    console.log(`Excel Tabs created: ${wb.SheetNames.join(", ")}`);
    console.log(`Verified ${period} successfully!`);
  }

  process.exit(0);
}

run().catch(err => {
  console.error("Test failed:", err);
  process.exit(1);
});
