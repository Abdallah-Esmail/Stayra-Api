import crypto from "crypto";
import { check, body, param } from "express-validator";
import slugify from "slugify";
import validatorMiddleware from "../../middlewares/validationMiddleware.js";
import { Hotel } from "../../models/index.js";

/* -------------------------------------------------------------------------- */
/*                                   Helpers                                  */
/* -------------------------------------------------------------------------- */

// amenities can arrive as an array, a JSON string or a comma separated
// string (multipart/form-data), the controller normalizes them.
const isListLike = (value) => Array.isArray(value) || typeof value === "string";

// Shared rules for the fields a customer / hotel owner can send.
// `required` = true on create, optional on update.
const hotelFieldsRules = (required) => {
  const rule = (field) => {
    const chain = check(field);
    return required
      ? chain.notEmpty().withMessage(`Hotel ${field} is required`).bail()
      : chain.optional();
  };

  return [
    rule("description")
      .isString()
      .withMessage("Description must be string")
      .isLength({ min: 20 })
      .withMessage("Too short hotel description")
      .isLength({ max: 2000 })
      .withMessage("Too long hotel description"),

    rule("address")
      .isString()
      .withMessage("Address must be string")
      .isLength({ min: 5 })
      .withMessage("Too short hotel address")
      .isLength({ max: 255 })
      .withMessage("Too long hotel address"),

    rule("city")
      .isString()
      .withMessage("City must be string")
      .isLength({ min: 2, max: 100 })
      .withMessage("City must be between 2 and 100 characters"),

    rule("country")
      .isString()
      .withMessage("Country must be string")
      .isLength({ min: 2, max: 100 })
      .withMessage("Country must be between 2 and 100 characters"),

    // Accepts landlines and international numbers (hotels rarely use mobiles only)
    rule("phone")
      .matches(/^\+?[0-9\s\-()]{7,20}$/)
      .withMessage("Invalid phone number"),

    rule("email")
      .isEmail()
      .withMessage("Invalid email address")
      .normalizeEmail({ gmail_remove_dots: false }),

    check("amenities")
      .optional()
      .custom(isListLike)
      .withMessage("amenities should be an array or a comma separated string"),

    // imageUrls: the max of 5 images is enforced by multer (maxCount)
  ];
};

/* -------------------------------------------------------------------------- */
/*                                 Validators                                 */
/* -------------------------------------------------------------------------- */

export const getHotelValidator = [
  // Hotel.id is a UUID
  param("id").isUUID().withMessage("Invalid hotel id format"),
  validatorMiddleware,
];

// Runs AFTER uploadHotelImage and BEFORE resizeHotelImage, so an invalid
// request is rejected before anything is uploaded to Cloudinary.
// The uploaded files are therefore checked on req.files, not req.body.
export const createHotelValidator = [
  check("name")
    .notEmpty()
    .withMessage("Hotel name is required")
    .bail()
    .isString()
    .withMessage("Name must be string")
    .bail()
    .isLength({ min: 3, max: 100 })
    .withMessage("Hotel name must be between 3 and 100 characters")
    .bail()
    .custom(async (val, { req }) => {
      // slugify drops non-latin characters, so an Arabic name gives ""
      const base = slugify(val, { lower: true, strict: true }) || "hotel";

      // Plain slug first, random suffix only on conflict (names can repeat).
      // The controller still maps a concurrent unique violation to 409.
      const taken = await Hotel.findOne({ where: { slug: base } });
      req.body.slug = taken
        ? `${base}-${crypto.randomBytes(3).toString("hex")}`
        : base; // always overwrites any slug sent by the client

      return true;
    }),

  ...hotelFieldsRules(true),

  check("mainImage")
    .custom((_, { req }) => Boolean(req.files?.mainImage?.length))
    .withMessage("Hotel mainImage is required"),

  validatorMiddleware,
];

// slug is never regenerated on update (the controller ignores it anyway).
// Images are optional on update.
export const updateHotelValidator = [
  body("name")
    .optional()
    .isString()
    .withMessage("Name must be string")
    .bail()
    .isLength({ min: 3, max: 100 })
    .withMessage("Hotel name must be between 3 and 100 characters"),

  ...hotelFieldsRules(false),

  validatorMiddleware,
];

export const approveHotelValidator = [
  param("id").isUUID().withMessage("Invalid hotel id format"),
  validatorMiddleware,
];

export const rejectHotelValidator = [
  param("id").isUUID().withMessage("Invalid hotel id format"),

  body("rejectionReason")
    .notEmpty()
    .withMessage("rejectionReason is required")
    .bail()
    .isString()
    .withMessage("rejectionReason must be string")
    .trim()
    .isLength({ min: 5 })
    .withMessage("Too short rejection reason")
    .isLength({ max: 500 })
    .withMessage("Too long rejection reason"),

  validatorMiddleware,
];
