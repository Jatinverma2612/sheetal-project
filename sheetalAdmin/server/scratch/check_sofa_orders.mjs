import mongoose from "mongoose";
import Order from "../models/order.model.js";
import User from "../models/user.model.js";

const MONGO_URI = "mongodb+srv://codeifyitservices_db_user:codeify1234@cluster0.lorfcjp.mongodb.net/next-ecommerce?appName=Cluster0";

async function run() {
  await mongoose.connect(MONGO_URI);

  const refDateObj = new Date();
  const periodEnd = new Date(refDateObj);
  periodEnd.setHours(23, 59, 59, 999);
  const periodStart = new Date(refDateObj);
  periodStart.setDate(periodStart.getDate() - 6);
  periodStart.setHours(0, 0, 0, 0);

  console.log("Weekly Range UTC:", periodStart.toISOString(), "to", periodEnd.toISOString());

  // Check ALL orders with Black Sofa in the database
  const allSofaOrders = await Order.find({
    "orderItems.name": { $regex: /sofa/i }
  }).populate("user", "name email").lean();

  console.log("\n--- ALL SOFA ORDERS IN DATABASE --- (" + allSofaOrders.length + " orders)");
  allSofaOrders.forEach(o => {
    const sofaItems = o.orderItems.filter(i => /sofa/i.test(i.name));
    sofaItems.forEach(item => {
      const inWeekly = o.createdAt >= periodStart && o.createdAt <= periodEnd;
      console.log({
        orderId: o._id.toString(),
        shortId: "#" + o._id.toString().slice(-8).toUpperCase(),
        customerName: o.user?.name || o.shippingAddress?.fullName,
        customerEmail: o.user?.email,
        productName: item.name,
        quantity: item.quantity,
        price: item.price,
        orderStatus: o.orderStatus,
        totalPrice: o.totalPrice,
        inWeeklyRange: inWeekly,
        istDate: new Date(o.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }),
      });
    });
  });

  // Check ALL orders placed by Jatin Verma this week
  console.log("\n--- JATIN VERMA ORDERS THIS WEEK ---");
  const jatinOrders = await Order.find({
    createdAt: { $gte: periodStart, $lte: periodEnd },
  }).populate("user", "name email").lean();

  const jatinWeekly = jatinOrders.filter(o => 
    (o.user?.name && /jatin/i.test(o.user.name)) || 
    (o.shippingAddress?.fullName && /jatin/i.test(o.shippingAddress.fullName))
  );

  console.log("Total orders by Jatin Verma this week:", jatinWeekly.length);
  jatinWeekly.forEach(o => {
    console.log(`Order #${o._id.toString().slice(-8).toUpperCase()} | Status: ${o.orderStatus} | Total: ₹${o.totalPrice} | Date: ${new Date(o.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}`);
    o.orderItems.forEach(i => {
      console.log(`   -> Item: "${i.name}" | Qty: ${i.quantity} | Price: ₹${i.price}`);
    });
  });

  // Check who else ordered this week
  console.log("\n--- ALL ORDERS THIS WEEK BY CUSTOMER ---");
  jatinOrders.forEach(o => {
    const cust = o.user?.name || o.shippingAddress?.fullName;
    const items = o.orderItems.map(i => `${i.name} (qty: ${i.quantity})`).join(", ");
    console.log(`Order #${o._id.toString().slice(-8).toUpperCase()} | Customer: ${cust} | Status: ${o.orderStatus} | Items: ${items}`);
  });

  process.exit(0);
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
