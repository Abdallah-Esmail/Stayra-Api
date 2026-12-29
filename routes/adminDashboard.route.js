import express from "express";
import dashboardController from "../controllers/adminDashboard.controller.js";
import * as authController from "../controllers/auth.controller.js";
import {
  bookingsChartValidator,
  revenueChartValidator,
} from "../utils/validatorSchemas/adminDashboardSchema.js";

const router = express.Router();

// Platform admins only (platform-wide statistics)
router.use(authController.protect, authController.allowedTo("admin"));

// GET /api/v1/dashboard/stats
router.get("/stats", dashboardController.getStatsCards);

// GET /api/v1/dashboard/room-availability
router.get("/room-availability", dashboardController.getRoomAvailability);

// GET /api/v1/dashboard/bookings-chart?period=week|month|year
router.get(
  "/bookings-chart",
  bookingsChartValidator,
  dashboardController.getBookingsChart,
);

// GET /api/v1/dashboard/revenue-chart?period=7days|30days|12months
router.get(
  "/revenue-chart",
  revenueChartValidator,
  dashboardController.getRevenueChart,
);

export default router;
