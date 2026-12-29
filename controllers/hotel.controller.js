import { Op } from "sequelize";
import sharp from "sharp";
import { Hotel, User } from "../models/index.js";
import asyncWrapper from "../middlewares/asyncWrapper.js";
import appError from "../utils/appError.js";
import httpStatusText from "../utils/httpStatusText.js";
import ApiFeatures from "../utils/apiFeatures.js";
import { sequelize } from "../config/database.js";
import cloudinary from "../config/cloudinary.js";
import { uploadMixOfImages } from "../middlewares/uploadImage.js";

/* -------------------------------------------------------------------------- */
/*                                   Helpers                                  */
/* -------------------------------------------------------------------------- */

// Fields a hotel owner is allowed to set/update.
// status, ownerId, slug and rejectionReason are NEVER taken from the client.
const OWNER_EDITABLE_FIELDS = [
  "name",
  "description",
  "address",
  "city",
  "country",
  "phone",
  "email",
  "mainImage",
  "imageUrls",
  "amenities",
];

const pick = (obj, keys) =>
  keys.reduce((acc, key) => {
    if (obj[key] !== undefined) acc[key] = obj[key];
    return acc;
  }, {});

const parseList = (value) => {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

// DB row -> API response (JSON strings -> arrays)
const formatHotel = (hotel) => {
  const data = hotel.toJSON();
  if ("imageUrls" in data) data.imageUrls = parseList(data.imageUrls);
  if ("amenities" in data) data.amenities = parseList(data.amenities);
  return data;
};

// Fields hidden from customer-facing responses
const PUBLIC_EXCLUDED_ATTRIBUTES = ["ownerId", "rejectionReason"];

// ApiFeatures accepts ?fields=, ?sort= and any column as a filter, so customers
// must not be able to use them to read or probe the hidden fields.
const sanitizePublicQuery = (query) => {
  const clean = { ...query };
  PUBLIC_EXCLUDED_ATTRIBUTES.forEach((field) => delete clean[field]);

  ["fields", "sort"].forEach((key) => {
    if (clean[key] === undefined) return;
    if (typeof clean[key] !== "string") {
      delete clean[key];
      return;
    }
    clean[key] = clean[key]
      .split(",")
      .filter(
        (field) =>
          !PUBLIC_EXCLUDED_ATTRIBUTES.includes(field.replace(/^-/, "")),
      )
      .join(",");
    if (!clean[key]) delete clean[key];
  });

  return clean;
};

/* -------------------------------------------------------------------------- */
/*                               Image handling                               */
/* -------------------------------------------------------------------------- */

// Upload: main image + up to 5 gallery images
const uploadHotelImage = uploadMixOfImages([
  { name: "mainImage", maxCount: 1 },
  { name: "imageUrls", maxCount: 5 },
]);

// Resize + upload one buffer to Cloudinary, returns the URL
const processAndUpload = async (buffer) => {
  const processedBuffer = await sharp(buffer)
    .resize(1920, 1080, {
      fit: "cover",
      withoutEnlargement: true,
    })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 90 })
    .toBuffer();

  const base64Image = `data:image/jpeg;base64,${processedBuffer.toString("base64")}`;

  const result = await cloudinary.uploader.upload(base64Image, {
    folder: "hotels",
  });

  return result.secure_url;
};

const resizeHotelImage = asyncWrapper(async (req, res, next) => {
  const mainFile = req.files?.mainImage?.[0];
  const galleryFiles = req.files?.imageUrls ?? [];

  // Image URLs must come only from our own uploads, never from the client body
  delete req.body.mainImage;
  delete req.body.imageUrls;

  try {
    if (mainFile) {
      req.body.mainImage = await processAndUpload(mainFile.buffer);
    }

    if (galleryFiles.length > 0) {
      req.body.imageUrls = await Promise.all(
        galleryFiles.map((file) => processAndUpload(file.buffer)),
      );
    }
  } catch (error) {
    return next(new appError(error.message, 500, httpStatusText.FAIL));
  }

  next();
});

/* -------------------------------------------------------------------------- */
/*                         Public (customer-facing) APIs                      */
/* -------------------------------------------------------------------------- */

// GET /api/v1/hotels?keyword=&city=&country=&sort=-createdAt&page=1&limit=10
// Approved hotels only
const getAllHotels = asyncWrapper(async (req, res) => {
  const query = sanitizePublicQuery(req.query);

  const apiFeatures = new ApiFeatures(query)
    .filter()
    .sort()
    .limitFields()
    .paginate();

  const queryOptions = apiFeatures.getQueryOptions();
  // Applied last so the client can never override it
  queryOptions.where = { ...queryOptions.where, status: "approved" };

  if (query.keyword) {
    queryOptions.where.name = { [Op.iLike]: `%${String(query.keyword)}%` };
  }

  if (!queryOptions.attributes) {
    queryOptions.attributes = { exclude: PUBLIC_EXCLUDED_ATTRIBUTES };
  }

  const { count, rows } = await Hotel.findAndCountAll(queryOptions);

  const paginationResult = apiFeatures.setPaginationResult(count);

  res.status(200).json({
    results: rows.length,
    paginationResult,
    data: rows.map(formatHotel),
  });
});

// GET /api/v1/hotels/:id
// Approved hotels only
const getHotel = asyncWrapper(async (req, res, next) => {
  const hotel = await Hotel.findOne({
    where: { id: req.params.id, status: "approved" },
    attributes: { exclude: PUBLIC_EXCLUDED_ATTRIBUTES },
  });

  if (!hotel) {
    return next(new appError("Hotel not found", 404, httpStatusText.FAIL));
  }

  res.status(200).json({
    status: httpStatusText.SUCCESS,
    data: formatHotel(hotel),
  });
});

/* -------------------------------------------------------------------------- */
/*                              Hotel owner APIs                              */
/* -------------------------------------------------------------------------- */

// POST /api/v1/hotels
// A customer submits a hotel registration request (status `pending`).
// The customer's role stays `customer` until an admin approves the hotel.
const createHotel = asyncWrapper(async (req, res, next) => {
  const ownerId = req.user.id;

  const existingHotel = await Hotel.findOne({ where: { ownerId } });
  if (existingHotel) {
    return next(
      new appError(
        "You have already registered a hotel",
        409,
        httpStatusText.FAIL,
      ),
    );
  }

  if (!req.body.mainImage) {
    return next(
      new appError("mainImage is required", 400, httpStatusText.FAIL),
    );
  }

  const data = pick(req.body, OWNER_EDITABLE_FIELDS);

  try {
    const hotel = await Hotel.create({
      ...data,
      ownerId, // from the authenticated user, never from the client
      slug: req.body.slug, // generated by the validation schema, not editable via OWNER_EDITABLE_FIELDS
      status: "pending",
    });

    res.status(201).json({
      status: httpStatusText.SUCCESS,
      data: formatHotel(hotel),
    });
  } catch (error) {
    // Concurrent requests: the UNIQUE constraint on owner_id is the final guard
    if (error.name === "SequelizeUniqueConstraintError") {
      const isSlugConflict = error.errors?.some((e) => e.path === "slug");
      return next(
        new appError(
          isSlugConflict
            ? "A hotel with this slug already exists"
            : "You have already registered a hotel",
          409,
          httpStatusText.FAIL,
        ),
      );
    }
    throw error;
  }
});

// GET /api/v1/hotels/my-hotel
const getMyHotel = asyncWrapper(async (req, res, next) => {
  const hotel = await Hotel.findOne({ where: { ownerId: req.user.id } });

  if (!hotel) {
    return next(
      new appError(
        "You have not registered a hotel yet",
        404,
        httpStatusText.FAIL,
      ),
    );
  }

  res.status(200).json({
    status: httpStatusText.SUCCESS,
    data: formatHotel(hotel),
  });
});

// PATCH /api/v1/hotels/my-hotel
// - hotel_owner: updates their approved hotel
// - customer: only while their registration is rejected (then call resubmit)
// Never changes status / ownerId / slug / rejectionReason
const updateMyHotel = asyncWrapper(async (req, res, next) => {
  const hotel = await Hotel.findOne({ where: { ownerId: req.user.id } });

  if (!hotel) {
    return next(
      new appError(
        "You have not registered a hotel yet",
        404,
        httpStatusText.FAIL,
      ),
    );
  }

  if (req.user.role === "customer" && hotel.status !== "rejected") {
    return next(
      new appError(
        "Only a rejected hotel registration can be updated",
        403,
        httpStatusText.FAIL,
      ),
    );
  }

  const data = pick(req.body, OWNER_EDITABLE_FIELDS);
  await hotel.update(data);

  res.status(200).json({
    status: httpStatusText.SUCCESS,
    data: formatHotel(hotel),
  });
});

// PATCH /api/v1/hotels/my-hotel/resubmit
// rejected -> pending (stays hidden until an admin approves it)
const resubmitMyHotel = asyncWrapper(async (req, res, next) => {
  const hotel = await Hotel.findOne({ where: { ownerId: req.user.id } });

  if (!hotel) {
    return next(
      new appError(
        "You have not registered a hotel yet",
        404,
        httpStatusText.FAIL,
      ),
    );
  }

  const [updated] = await Hotel.update(
    { status: "pending", rejectionReason: null },
    { where: { id: hotel.id, status: "rejected" } },
  );

  if (!updated) {
    return next(
      new appError(
        "Only rejected hotels can be resubmitted",
        400,
        httpStatusText.FAIL,
      ),
    );
  }

  await hotel.reload();

  res.status(200).json({
    status: httpStatusText.SUCCESS,
    data: formatHotel(hotel),
  });
});

/* -------------------------------------------------------------------------- */
/*                               Platform admin APIs                          */
/* -------------------------------------------------------------------------- */

// GET /api/v1/hotels/admin?status=pending&keyword=&city=&page=1&limit=10
// All statuses
const getAllHotelsForAdmin = asyncWrapper(async (req, res, next) => {
  const { status, keyword } = req.query;

  if (status && !["pending", "approved", "rejected"].includes(status)) {
    return next(
      new appError(
        "status must be one of: pending, approved, rejected",
        400,
        httpStatusText.FAIL,
      ),
    );
  }

  const apiFeatures = new ApiFeatures(req.query)
    .filter()
    .sort()
    .limitFields()
    .paginate();

  const queryOptions = apiFeatures.getQueryOptions();

  if (keyword) {
    queryOptions.where.name = { [Op.iLike]: `%${String(keyword)}%` };
  }

  queryOptions.include = [
    {
      model: User,
      as: "owner",
      attributes: ["id", "firstName", "lastName", "email", "phone"],
    },
  ];

  const { count, rows } = await Hotel.findAndCountAll(queryOptions);

  const paginationResult = apiFeatures.setPaginationResult(count);

  res.status(200).json({
    results: rows.length,
    paginationResult,
    data: rows.map(formatHotel),
  });
});

// GET /api/v1/hotels/admin/:id
const getHotelForAdmin = asyncWrapper(async (req, res, next) => {
  const hotel = await Hotel.findByPk(req.params.id, {
    include: [
      {
        model: User,
        as: "owner",
        attributes: ["id", "firstName", "lastName", "email", "phone"],
      },
    ],
  });

  if (!hotel) {
    return next(new appError("Hotel not found", 404, httpStatusText.FAIL));
  }

  res.status(200).json({
    status: httpStatusText.SUCCESS,
    data: formatHotel(hotel),
  });
});

// PATCH /api/v1/hotels/:id/approve
// pending -> approved AND owner's role customer -> hotel_owner, in ONE transaction
const approveHotel = asyncWrapper(async (req, res, next) => {
  const { id } = req.params;

  const hotel = await Hotel.findByPk(id);
  if (!hotel) {
    return next(new appError("Hotel not found", 404, httpStatusText.FAIL));
  }

  await sequelize.transaction(async (t) => {
    // Conditional update keeps the transition atomic if two admins act at once
    const [updated] = await Hotel.update(
      { status: "approved", rejectionReason: null },
      { where: { id, status: "pending" }, transaction: t },
    );

    if (!updated) {
      throw new appError(
        "Only pending hotels can be approved",
        400,
        httpStatusText.FAIL,
      );
    }

    const [roleUpdated] = await User.update(
      { role: "hotel_owner" },
      { where: { id: hotel.ownerId, role: "customer" }, transaction: t },
    );

    // Throwing here rolls the hotel approval back too
    if (!roleUpdated) {
      throw new appError(
        "The hotel's owner is not a customer account, approval was rolled back",
        409,
        httpStatusText.FAIL,
      );
    }
  });

  await hotel.reload();

  res.status(200).json({
    status: httpStatusText.SUCCESS,
    data: formatHotel(hotel),
  });
});

// PATCH /api/v1/hotels/:id/reject   body: { rejectionReason }
// pending -> rejected (reason is required)
const rejectHotel = asyncWrapper(async (req, res, next) => {
  const { id } = req.params;
  const rejectionReason =
    typeof req.body.rejectionReason === "string"
      ? req.body.rejectionReason.trim()
      : "";

  if (!rejectionReason) {
    return next(
      new appError("rejectionReason is required", 400, httpStatusText.FAIL),
    );
  }

  const hotel = await Hotel.findByPk(id);
  if (!hotel) {
    return next(new appError("Hotel not found", 404, httpStatusText.FAIL));
  }

  const [updated] = await Hotel.update(
    { status: "rejected", rejectionReason },
    { where: { id, status: "pending" } },
  );

  if (!updated) {
    return next(
      new appError(
        "Only pending hotels can be rejected",
        400,
        httpStatusText.FAIL,
      ),
    );
  }

  await hotel.reload();

  res.status(200).json({
    status: httpStatusText.SUCCESS,
    data: formatHotel(hotel),
  });
});

export default {
  uploadHotelImage,
  resizeHotelImage,
  getAllHotels,
  getHotel,
  createHotel,
  getMyHotel,
  updateMyHotel,
  resubmitMyHotel,
  getAllHotelsForAdmin,
  getHotelForAdmin,
  approveHotel,
  rejectHotel,
};
