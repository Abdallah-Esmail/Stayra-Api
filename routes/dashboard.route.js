import express from "express";
import dashboardController from "../controllers/dashboard.controller.js";
import * as authController from "../controllers/auth.controller.js";

const router = express.Router();

router.use(
  authController.protect,
  authController.allowedTo("admin", "manager"),
);

// GET /api/v1/dashboard/stats
router.get("/stats", dashboardController.getStatsCards);

// GET /api/v1/dashboard/room-availability
router.get("/room-availability", dashboardController.getRoomAvailability);

// GET	/api/v1/dashboard/bookings-chart?period=week
router.get("/bookings-chart", dashboardController.getBookingsChart);

// GET /api/v1/dashboard/revenue-chart?period=7days|30days|12months
router.get("/revenue-chart", dashboardController.getRevenueChart);

export default router;
