// Load env vars first
import "dotenv/config";

// Import Libraries
import express from "express";
import morgan from "morgan";
import qs from "qs";
import cors from "cors";
import rateLimit from "express-rate-limit";

// Import Utils
import httpStatusText from "./utils/httpStatusText.js";
import globalError from "./middlewares/errorMiddleware.js";

import dbConnection from "./config/database.js";

// Import Models
import "./models/index.js";

// Import Routes
import userRoute from "./routes/user.route.js";
import authRoute from "./routes/auth.route.js";
import bookingRoute from "./routes/booking.route.js";
import roomRoute from "./routes/room.route.js";
import hotelRoute from "./routes/hotel.route.js";
import ownerDashboardRoute from "./routes/ownerDashboard.route.js";
import adminDashboardRoute from "./routes/adminDashboard.route.js";

import bookingController from "./controllers/booking.controller.js";

// Express app
const app = express();

// Database connection
let dbInitialized = false;
let dbInitializationPromise = null;

const initializeDatabase = async () => {
  if (dbInitialized) return;

  if (!dbInitializationPromise) {
    dbInitializationPromise = (async () => {
      await dbConnection();
      dbInitialized = true;
    })().catch((error) => {
      dbInitializationPromise = null;
      throw error;
    });
  }

  await dbInitializationPromise;
};

// Initialize database for incoming requests
app.use(async (req, res, next) => {
  try {
    await initializeDatabase();
    next();
  } catch (error) {
    console.error("Database initialization failed:", error);

    res.status(503).json({
      status: httpStatusText.ERROR,
      message: "Database connection failed",
    });
  }
});

// Cors
app.use(
  cors({
    origin: ["https://stayra-hotel.vercel.app", "http://localhost:3000"],
    credentials: true,
  }),
);

// Webhook
app.post(
  "/webhook-checkout",
  express.raw({ type: "application/json" }),
  bookingController.webhookCheckout,
);

// Rate Limiting
const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  message: "Too many requests",
});

app.use(globalLimiter);

// Middlewares
app.use(express.json({ limit: "20kb" }));

if (process.env.NODE_ENV === "development") {
  app.use(morgan("dev"));
  console.log(`mode: ${process.env.NODE_ENV}`);
}

// Query String parser
app.set("query parser", (str) => qs.parse(str));

// Mount Routes
app.use("/api/v1/users", userRoute);
app.use("/api/v1/auth", authRoute);
app.use("/api/v1/bookings", bookingRoute);
app.use("/api/v1/rooms", roomRoute);
app.use("/api/v1/hotels", hotelRoute);
app.use("/api/v1/owner-dashboard", ownerDashboardRoute);
app.use("/api/v1/admin-dashboard", adminDashboardRoute);

// Global middleware for not found router
app.use((req, res) =>
  res.status(404).json({
    status: httpStatusText.ERROR,
    message: "Route not found",
  }),
);

// Global error handler
app.use(globalError);

// Export Express app for Vercel
export default app;
