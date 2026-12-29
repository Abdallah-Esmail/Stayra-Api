import express from "express";
import bookingController from "../controllers/booking.controller.js";
import { protect, allowedTo } from "../controllers/auth.controller.js";
import {
  createBookingValidator,
  getBookingValidator,
  cancelValidator,
  checkoutValidator,
} from "../utils/validatorSchemas/bookingSchema.js";

const router = express.Router({ mergeParams: true });

router.use(protect);

// Roles follow BUSINESS_RULES.md:
// - customer: the only role that can create bookings
// - hotel_owner: sees and handles the bookings of their own hotel's rooms
// - admin: sees every booking and can cancel any pending one

// Static paths first: "/my" and "/hotel" must be declared before "/:id"

// GET /api/v1/bookings            (all bookings)
router.get("/", allowedTo("admin"), bookingController.getAllBookings);

// GET /api/v1/bookings/my         (the logged-in user's own bookings)
router.get(
  "/my",
  allowedTo("customer", "hotel_owner"),
  bookingController.getMyBookings,
);

// GET /api/v1/bookings/hotel      (bookings of the owner's hotel)
router.get(
  "/hotel",
  allowedTo("hotel_owner"),
  bookingController.getHotelBookings,
);

// POST /api/v1/bookings           (creates a pending booking that holds the room)
router.post(
  "/",
  allowedTo("customer"),
  createBookingValidator,
  bookingController.createBooking,
);

// GET /api/v1/bookings/:id        (the booking's customer, its hotel's owner, or an admin)
router.route("/:id").get(getBookingValidator, bookingController.getBooking);

// PATCH /api/v1/bookings/:id/cancel
// Any logged-in user can call it; the controller allows only the booking's
// customer or an admin, and only while the booking is pending.
router.patch(
  "/:id/cancel",
  allowedTo("customer", "hotel_owner", "admin"),
  cancelValidator,
  bookingController.cancelBooking,
);

// PATCH /api/v1/bookings/:id/check-in   (hotel owner, own hotel only)
router.patch(
  "/:id/check-in",
  allowedTo("hotel_owner"),
  getBookingValidator,
  bookingController.checkInBooking,
);

// PATCH /api/v1/bookings/:id/check-out  (hotel owner, own hotel only)
router.patch(
  "/:id/check-out",
  allowedTo("hotel_owner"),
  getBookingValidator,
  bookingController.checkOutBooking,
);

// POST /api/v1/bookings/:id/checkout-session
// Only the booking's own customer can pay (checked in the controller).
router.post(
  "/:id/checkout-session",
  allowedTo("customer"),
  checkoutValidator,
  bookingController.checkoutSession,
);

export default router;
