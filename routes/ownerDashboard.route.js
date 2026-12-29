import express from "express";
import ownerDashboardController from "../controllers/ownerDashboard.controller.js";
import * as authController from "../controllers/auth.controller.js";
import {
  bookingsChartValidator,
  revenueChartValidator,
  recentBookingsValidator,
} from "../utils/validatorSchemas/ownerDashboardSchema.js";

const router = express.Router();

// Hotel owners only. attachOwnerScope finds the owner's hotel and rooms from
// req.user, so every endpoint below is limited to that hotel.
router.use(
  authController.protect,
  authController.allowedTo("hotel_owner"),
  ownerDashboardController.attachOwnerScope,
);

// GET /api/v1/owner-dashboard/stats
router.get("/stats", ownerDashboardController.getStatsCards);

// GET /api/v1/owner-dashboard/room-availability
router.get("/room-availability", ownerDashboardController.getRoomAvailability);

// GET /api/v1/owner-dashboard/bookings-chart?period=week|month|year
router.get(
  "/bookings-chart",
  bookingsChartValidator,
  ownerDashboardController.getBookingsChart,
);

// GET /api/v1/owner-dashboard/revenue-chart?period=7days|30days|12months
router.get(
  "/revenue-chart",
  revenueChartValidator,
  ownerDashboardController.getRevenueChart,
);

// GET /api/v1/owner-dashboard/recent-bookings?limit=5
router.get(
  "/recent-bookings",
  recentBookingsValidator,
  ownerDashboardController.getRecentBookings,
);

export default router;
