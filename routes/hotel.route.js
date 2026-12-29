import express from "express";
import hotelController from "../controllers/hotel.controller.js";
import { protect, allowedTo } from "../controllers/auth.controller.js";
import {
  createHotelValidator,
  updateHotelValidator,
  getHotelValidator,
  approveHotelValidator,
  rejectHotelValidator,
} from "../utils/validatorSchemas/hotelSchema.js";

const router = express.Router({ mergeParams: true });

// Roles follow BUSINESS_RULES.md:
// - customer: submits ONE hotel registration, may update it only while it is
//   rejected, and resubmits it. Their role stays `customer` until approval.
// - hotel_owner: a customer whose hotel was approved by an admin.
// - admin: approves / rejects hotels. Cannot own or manage a hotel's rooms.
// Auth is applied per route (not router.use) because browsing approved
// hotels is public.
const customerOnly = [protect, allowedTo("customer")];
const customerOrOwner = [protect, allowedTo("customer", "hotel_owner")];
const adminOnly = [protect, allowedTo("admin")];

// ---------------------------------------------------------------------------
// Public: approved hotels only (the controller forces status = "approved")
// ---------------------------------------------------------------------------
router.get("/", hotelController.getAllHotels);

// ---------------------------------------------------------------------------
// Customer: submit a hotel registration request (status starts as `pending`)
// Order: upload -> validator -> resize -> controller. The validator runs before
// resize so invalid requests never upload images to Cloudinary.
// ---------------------------------------------------------------------------
router.post(
  "/",
  customerOnly,
  hotelController.uploadHotelImage,
  createHotelValidator,
  hotelController.resizeHotelImage,
  hotelController.createHotel,
);

// ---------------------------------------------------------------------------
// Own hotel: a customer (pending / rejected) or a hotel owner (approved)
// The controller limits a customer's update to a rejected registration.
// ---------------------------------------------------------------------------
router
  .route("/my-hotel")
  .get(customerOrOwner, hotelController.getMyHotel)
  .patch(
    customerOrOwner,
    hotelController.uploadHotelImage,
    updateHotelValidator,
    hotelController.resizeHotelImage,
    hotelController.updateMyHotel,
  );

// rejected -> pending (only a customer can have a rejected registration)
router.patch(
  "/my-hotel/resubmit",
  customerOnly,
  hotelController.resubmitMyHotel,
);

// ---------------------------------------------------------------------------
// Platform admin
// approve also upgrades the owner's role to hotel_owner (same transaction)
// ---------------------------------------------------------------------------
router.get("/admin", adminOnly, hotelController.getAllHotelsForAdmin);

router.get(
  "/admin/:id",
  adminOnly,
  getHotelValidator,
  hotelController.getHotelForAdmin,
);

router.patch(
  "/:id/approve",
  adminOnly,
  approveHotelValidator,
  hotelController.approveHotel,
);

router.patch(
  "/:id/reject",
  adminOnly,
  rejectHotelValidator,
  hotelController.rejectHotel,
);

// ---------------------------------------------------------------------------
// Public: single approved hotel
// Must stay LAST among the GET routes, otherwise "/:id" would swallow
// "/my-hotel" and "/admin".
// ---------------------------------------------------------------------------
router.get("/:id", getHotelValidator, hotelController.getHotel);

export default router;
