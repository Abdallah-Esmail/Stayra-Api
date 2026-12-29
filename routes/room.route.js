import express from "express";
import roomController from "../controllers/room.controller.js";
import * as authController from "../controllers/auth.controller.js";
import {
  createRoomValidator,
  updateRoomValidator,
  getRoomValidator,
  deleteRoomValidator,
  checkAvailableRoomsValidator,
  checkRoomAvailabilityValidator,
} from "../utils/validatorSchemas/roomSchema.js";

const router = express.Router();

// Auth is applied per route: browsing/availability is public (approved hotels
// only, enforced in the controller), room management is for hotel owners only.
const ownerOnly = [
  authController.protect,
  authController.allowedTo("hotel_owner"),
];

// ---------------------------------------------------------------------------
// Public (customer-facing): rooms of APPROVED hotels only.
// Controller must join Hotel and force hotel.status = "approved" (rule 4.1),
// and availability must also check room.status = "available" + overlap (5.5, 6.3).
// Static paths stay above "/:id" so they are never swallowed by it.
// ---------------------------------------------------------------------------
router.get(
  "/check-available-rooms",
  checkAvailableRoomsValidator,
  roomController.checkAvailableRooms,
);

router.get(
  "/:id/check-availability",
  checkRoomAvailabilityValidator,
  roomController.checkAvailability,
);

router.get("/", roomController.getAllRooms);

// ---------------------------------------------------------------------------
// Hotel owner: manage rooms of OWN hotel only (rules 5.1 - 5.4)
// Controller rules:
//  - hotelId comes from the owner's hotel (Hotel.ownerId = req.user.id),
//    never from the client
//  - update / delete: verify room.hotelId === owner's hotel id (else 403/404)
//  - delete: reject if the room has pending/confirmed bookings
//  - changing price/capacity/status must not touch existing bookings
// upload -> resize -> validator -> controller (body is empty until multer runs)
// ---------------------------------------------------------------------------
router.post(
  "/",
  ownerOnly,
  roomController.uploadRoomImage,
  roomController.resizeRoomImage,
  createRoomValidator,
  roomController.createRoom,
);

router
  .route("/:id")
  .get(getRoomValidator, roomController.getRoom) // approved hotels only
  .patch(
    ownerOnly,
    roomController.uploadRoomImage,
    roomController.resizeRoomImage,
    updateRoomValidator,
    roomController.updateRoom,
  )
  .delete(ownerOnly, deleteRoomValidator, roomController.deleteRoom);

export default router;
