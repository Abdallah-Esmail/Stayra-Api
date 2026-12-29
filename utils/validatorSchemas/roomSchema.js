import { body, param, query } from "express-validator";
import validatorMiddleware from "../../middlewares/validationMiddleware.js";

const roomTypes = ["single", "double", "suite", "deluxe"];
const roomStatuses = ["available", "maintenance", "unAvailable"]; // rule 5.4

/* ------------------------------- Helpers --------------------------------- */

// Fields the client must never control (rules 4.2 / 5.1):
// the room's hotel is derived from the authenticated owner in the controller.
const forbiddenFields = ["hotelId", "hotel_id", "ownerId", "owner_id"].map(
  (field) =>
    body(field)
      .not()
      .exists()
      .withMessage(`${field} cannot be set by the client`),
);

const DATE_OPTIONS = {
  format: "YYYY-MM-DD",
  strictMode: true,
  delimiters: ["-"],
};

const dateQuery = (field) =>
  query(field)
    .notEmpty()
    .withMessage(`${field} is required`)
    .bail()
    .isDate(DATE_OPTIONS)
    .withMessage(`${field} must be a valid date in YYYY-MM-DD format`);

// Rule 6.2: check-in cannot be in the past (today is allowed).
// YYYY-MM-DD strings compare correctly as text. Same UTC "today" as the controller.
const checkInNotInPast = query("checkIn").custom((value) => {
  const today = new Date().toISOString().slice(0, 10);
  if (value < today) {
    throw new Error("checkIn cannot be in the past");
  }
  return true;
});

// Runs only when both dates are valid, so it never adds a misleading second error
const checkOutAfterCheckIn = query("checkOut").custom((value, { req }) => {
  const { checkIn } = req.query;
  const valid = (d) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);
  if (!valid(value) || !valid(checkIn)) return true;

  if (new Date(value) <= new Date(checkIn)) {
    throw new Error("checkOut must be after checkIn");
  }
  return true;
});

const roomIdParam = param("id")
  .isUUID(4)
  .withMessage("Invalid Room ID format (Must be UUIDv4)");

// amenities can arrive as an array, JSON string or comma separated string (multipart)
const amenitiesRule = body("amenities")
  .optional()
  .custom((value) => Array.isArray(value) || typeof value === "string")
  .withMessage("amenities should be an array or a comma separated string");

const imageUrlsRules = [
  body("imageUrls")
    .optional()
    .isArray({ max: 3 })
    .withMessage("imageUrls must be an array of up to 3 images"),

  body("imageUrls.*")
    .optional()
    .isString()
    .withMessage("Each item in imageUrls must be a string/URL"),
];

/* ------------------------------ Validators ------------------------------- */

// Runs AFTER uploadRoomImage + resizeRoomImage (req.body.mainImage = Cloudinary URL).
// roomNumber uniqueness inside the hotel is enforced by the DB unique
// (hotelId, roomNumber) constraint and handled in the controller (409).
export const createRoomValidator = [
  ...forbiddenFields,

  body("roomNumber")
    .isString()
    .withMessage("Room number must be a string")
    .bail()
    .trim()
    .notEmpty()
    .withMessage("Room number is required"),

  body("type")
    .notEmpty()
    .withMessage("Room type is required")
    .bail()
    .isIn(roomTypes)
    .withMessage(`Type must be one of: ${roomTypes.join(", ")}`),

  body("pricePerNight")
    .notEmpty()
    .withMessage("Price per night is required")
    .bail()
    .isFloat({ min: 0 })
    .withMessage("Price per night must not be negative"),

  body("capacity")
    .notEmpty()
    .withMessage("Capacity is required")
    .bail()
    .isInt({ min: 1 })
    .withMessage("Capacity must be an integer greater than zero"),

  body("status")
    .optional()
    .isIn(roomStatuses)
    .withMessage(`Status must be one of: ${roomStatuses.join(", ")}`),

  body("description")
    .optional()
    .isString()
    .withMessage("Description must be a string")
    .trim(),

  body("mainImage")
    .notEmpty()
    .withMessage("Main image is required")
    .bail()
    .isString()
    .withMessage("Main image must be a valid path or URL"),

  amenitiesRule,

  ...imageUrlsRules,

  validatorMiddleware,
];

export const updateRoomValidator = [
  roomIdParam,
  ...forbiddenFields,

  body("roomNumber")
    .optional()
    .isString()
    .withMessage("Room number must be a string")
    .bail()
    .trim()
    .notEmpty()
    .withMessage("Room number cannot be empty"),

  body("type")
    .optional()
    .isIn(roomTypes)
    .withMessage(`Type must be one of: ${roomTypes.join(", ")}`),

  body("pricePerNight")
    .optional()
    .isFloat({ min: 0 })
    .withMessage("Price per night must not be negative"),

  body("capacity")
    .optional()
    .isInt({ min: 1 })
    .withMessage("Capacity must be an integer greater than zero"),

  body("status")
    .optional()
    .isIn(roomStatuses)
    .withMessage(`Status must be one of: ${roomStatuses.join(", ")}`),

  body("description")
    .optional()
    .isString()
    .withMessage("Description must be a string")
    .trim(),

  body("mainImage")
    .optional()
    .isString()
    .withMessage("Main image must be a valid path or URL"),

  amenitiesRule,

  ...imageUrlsRules,

  validatorMiddleware,
];

export const getRoomValidator = [roomIdParam, validatorMiddleware];

export const deleteRoomValidator = [roomIdParam, validatorMiddleware];

// GET /rooms/:id/check-availability?checkIn=&checkOut=&guests=(optional)
export const checkRoomAvailabilityValidator = [
  roomIdParam,
  dateQuery("checkIn"),
  dateQuery("checkOut"),
  checkInNotInPast,
  checkOutAfterCheckIn,
  query("guests")
    .optional()
    .isInt({ min: 1 })
    .withMessage("guests must be a positive integer"),
  validatorMiddleware,
];

// GET /rooms/check-available-rooms?checkIn=&checkOut=&guests=&hotelId=(optional)
export const checkAvailableRoomsValidator = [
  dateQuery("checkIn"),
  dateQuery("checkOut"),
  checkInNotInPast,
  checkOutAfterCheckIn,
  query("guests")
    .notEmpty()
    .withMessage("guests is required")
    .bail()
    .isInt({ min: 1 })
    .withMessage("guests must be a positive integer"),
  query("hotelId").optional().isUUID().withMessage("Invalid hotel id format"),
  validatorMiddleware,
];
