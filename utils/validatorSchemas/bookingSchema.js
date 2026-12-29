import { body, param } from "express-validator";
import validatorMiddleware from "../../middlewares/validationMiddleware.js";
import { getTodayInTimezone } from "../dateUtils.js";

const DATE_OPTIONS = { format: "YYYY-MM-DD", strictMode: true };

// userId and totalPrice are NOT accepted from the client:
// the user comes from req.user and the price is calculated by the backend.
export const createBookingValidator = [
  body("roomId")
    .notEmpty()
    .withMessage("Room ID is required")
    .bail()
    .isUUID(4)
    .withMessage("Invalid Room ID format (Must be UUIDv4)"),

  body("checkIn")
    .notEmpty()
    .withMessage("Check-in date is required")
    .bail()
    .isDate(DATE_OPTIONS)
    .withMessage("Invalid date format (Must be YYYY-MM-DD)")
    .bail()
    .custom((value) => {
      // Same-day check-in is allowed; "today" is in the platform timezone
      if (value < getTodayInTimezone()) {
        throw new Error("Check-in date cannot be in the past");
      }
      return true;
    }),

  body("checkOut")
    .notEmpty()
    .withMessage("Check-out date is required")
    .bail()
    .isDate(DATE_OPTIONS)
    .withMessage("Invalid date format (Must be YYYY-MM-DD)")
    .bail()
    .custom((value, { req }) => {
      if (typeof req.body.checkIn === "string" && value <= req.body.checkIn) {
        throw new Error("Check-out date must be strictly after check-in date");
      }
      return true;
    }),

  body("guestsCount")
    .notEmpty()
    .withMessage("Guests count is required")
    .bail()
    .isInt({ min: 1 })
    .withMessage("Guests count must be an integer and at least 1")
    .toInt(),

  validatorMiddleware,
];

export const getBookingValidator = [
  param("id")
    .isUUID(4)
    .withMessage("Invalid Booking ID format (Must be UUIDv4)"),

  validatorMiddleware,
];

export const cancelValidator = [
  param("id")
    .isUUID(4)
    .withMessage("Invalid Booking ID format (Must be UUIDv4)"),

  validatorMiddleware,
];

export const checkoutValidator = [
  param("id")
    .isUUID(4)
    .withMessage("Invalid Booking ID format (Must be UUIDv4)"),

  validatorMiddleware,
];
