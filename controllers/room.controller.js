import { Op } from "sequelize";
import sharp from "sharp";
import { Room, Booking, Hotel } from "../models/index.js";
import asyncWrapper from "../middlewares/asyncWrapper.js";
import appError from "../utils/appError.js";
import httpStatusText from "../utils/httpStatusText.js";
import ApiFeatures from "../utils/apiFeatures.js";
import cloudinary from "../config/cloudinary.js";
import { uploadMixOfImages } from "../middlewares/uploadImage.js";

/* -------------------------------------------------------------------------- */
/*                                   Helpers                                  */
/* -------------------------------------------------------------------------- */

const HOLD_MINUTES = 15;

// Fields an owner may set. hotelId is NEVER taken from the client (rules 4.2 / 5.1).
const ROOM_EDITABLE_FIELDS = [
  "roomNumber",
  "type",
  "description",
  "capacity",
  "pricePerNight",
  "status",
  "amenities",
  "mainImage",
  "imageUrls",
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
const formatRoom = (room) => {
  const data = room.toJSON();
  if ("imageUrls" in data) data.imageUrls = parseList(data.imageUrls);
  if ("amenities" in data) data.amenities = parseList(data.amenities);
  return data;
};

const isDate = (d) =>
  typeof d === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(d) &&
  !Number.isNaN(Date.parse(d));

// Returns an error message, or null when the stay dates are valid (rule 6.2)
const validateStay = (checkIn, checkOut) => {
  if (!isDate(checkIn) || !isDate(checkOut)) {
    return "checkIn and checkOut are required in YYYY-MM-DD format";
  }
  const today = new Date().toISOString().slice(0, 10);
  if (checkIn < today) return "checkIn cannot be in the past";
  if (checkOut <= checkIn) return "checkOut must be after checkIn";
  return null;
};

// Active reservation = confirmed, or pending still inside its 15-minute hold (6.3 / 9)
const activeBookingCondition = () => ({
  [Op.or]: [
    { status: "confirmed" },
    {
      status: "pending",
      createdAt: { [Op.gt]: new Date(Date.now() - HOLD_MINUTES * 60 * 1000) },
    },
  ],
});

// Existing.checkIn < requested.checkOut AND Existing.checkOut > requested.checkIn
const overlapCondition = (checkIn, checkOut) => ({
  checkIn: { [Op.lt]: checkOut },
  checkOut: { [Op.gt]: checkIn },
});

// Customer-facing queries only see rooms of approved hotels (rule 4.1)
const approvedHotelInclude = () => ({
  model: Hotel,
  as: "hotel",
  attributes: ["id", "name", "slug", "city", "country"],
  where: { status: "approved" },
  required: true,
});

// The owner's own approved hotel, derived from the authenticated user only
const getOwnerHotel = async (userId) => {
  const hotel = await Hotel.findOne({ where: { ownerId: userId } });
  if (!hotel || hotel.status !== "approved") {
    throw new appError(
      "You do not own an approved hotel",
      403,
      httpStatusText.FAIL,
    );
  }
  return hotel;
};

// A room that belongs to the owner's hotel, otherwise 404 (no info leak)
const getOwnedRoom = async (roomId, hotelId) => {
  const room = await Room.findOne({ where: { id: roomId, hotelId } });
  if (!room) {
    throw new appError("Room not found", 404, httpStatusText.FAIL);
  }
  return room;
};

// Room number must be unique within its hotel (rule 5.2) - DB constraint is the final guard
const rethrowRoomConflict = (error) => {
  if (error.name === "SequelizeUniqueConstraintError") {
    throw new appError(
      "A room with this number already exists in your hotel",
      409,
      httpStatusText.FAIL,
    );
  }
  throw error;
};

/* -------------------------------------------------------------------------- */
/*                               Image handling                               */
/* -------------------------------------------------------------------------- */

// Upload: main image + up to 3 gallery images
const uploadRoomImage = uploadMixOfImages([
  { name: "mainImage", maxCount: 1 },
  { name: "imageUrls", maxCount: 3 },
]);

const processAndUpload = async (buffer) => {
  const processedBuffer = await sharp(buffer)
    .resize(1920, 1080, { fit: "cover", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 90 })
    .toBuffer();

  const base64Image = `data:image/jpeg;base64,${processedBuffer.toString("base64")}`;

  const result = await cloudinary.uploader.upload(base64Image, {
    folder: "rooms",
  });

  return result.secure_url;
};

const resizeRoomImage = asyncWrapper(async (req, res, next) => {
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

// GET /api/v1/rooms?hotelId=&capacity[gte]=&sort=pricePerNight&page=1&limit=10
// Rooms of approved hotels only
const getAllRooms = asyncWrapper(async (req, res) => {
  const apiFeatures = new ApiFeatures(req.query)
    .filter()
    .sort()
    .limitFields()
    .paginate();

  const queryOptions = apiFeatures.getQueryOptions();
  queryOptions.include = [approvedHotelInclude()];

  const { count, rows } = await Room.findAndCountAll(queryOptions);

  const paginationResult = apiFeatures.setPaginationResult(count);
  res.status(200).json({
    results: rows.length,
    paginationResult,
    data: rows.map(formatRoom),
  });
});

// GET /api/v1/rooms/:id  (approved hotels only)
const getRoom = asyncWrapper(async (req, res, next) => {
  const room = await Room.findOne({
    where: { id: req.params.id },
    include: [approvedHotelInclude()],
  });

  if (!room) {
    return next(new appError("Room not found", 404, httpStatusText.FAIL));
  }

  res
    .status(200)
    .json({ status: httpStatusText.SUCCESS, data: formatRoom(room) });
});

// GET /api/v1/rooms/:id/check-availability?checkIn=&checkOut=&guests=n(optional)
const checkAvailability = asyncWrapper(async (req, res, next) => {
  const { id } = req.params;
  const { checkIn, checkOut, guests } = req.query;

  const dateError = validateStay(checkIn, checkOut);
  if (dateError) {
    return next(new appError(dateError, 400, httpStatusText.FAIL));
  }

  let guestsCount;
  if (guests !== undefined) {
    guestsCount = Number(guests);
    if (!Number.isInteger(guestsCount) || guestsCount < 1) {
      return next(
        new appError(
          "guests must be a positive integer",
          400,
          httpStatusText.FAIL,
        ),
      );
    }
  }

  const room = await Room.findOne({
    where: { id },
    include: [approvedHotelInclude()],
  });
  if (!room) {
    return next(new appError("Room not found", 404, httpStatusText.FAIL));
  }

  const overlappingCount = await Booking.count({
    where: {
      roomId: id,
      ...overlapCondition(checkIn, checkOut),
      ...activeBookingCondition(),
    },
  });

  const fitsGuests = guestsCount === undefined || guestsCount <= room.capacity;
  const isAvailable =
    room.status === "available" && fitsGuests && overlappingCount === 0;

  res.status(200).json({
    status: httpStatusText.SUCCESS,
    data: { roomId: room.id, isAvailable },
  });
});

// GET /api/v1/rooms/check-available-rooms?checkIn=&checkOut=&guests=n&hotelId=(optional)
const checkAvailableRooms = asyncWrapper(async (req, res, next) => {
  const { checkIn, checkOut, guests, hotelId } = req.query;

  const dateError = validateStay(checkIn, checkOut);
  if (dateError) {
    return next(new appError(dateError, 400, httpStatusText.FAIL));
  }

  const guestsCount = Number(guests);
  if (!Number.isInteger(guestsCount) || guestsCount < 1) {
    return next(
      new appError(
        "guests must be a positive integer",
        400,
        httpStatusText.FAIL,
      ),
    );
  }

  const conflictingBookings = await Booking.findAll({
    where: {
      ...overlapCondition(checkIn, checkOut),
      ...activeBookingCondition(),
    },
    attributes: ["roomId"],
  });

  const bookedRoomIds = [...new Set(conflictingBookings.map((b) => b.roomId))];

  const where = {
    status: "available",
    capacity: { [Op.gte]: guestsCount },
  };
  if (bookedRoomIds.length > 0) where.id = { [Op.notIn]: bookedRoomIds };
  if (typeof hotelId === "string" && hotelId) where.hotelId = hotelId;

  const availableRooms = await Room.findAll({
    where,
    include: [approvedHotelInclude()],
  });

  res.status(200).json({
    results: availableRooms.length,
    data: availableRooms.map(formatRoom),
  });
});

/* -------------------------------------------------------------------------- */
/*                              Hotel owner APIs                              */
/* -------------------------------------------------------------------------- */

// POST /api/v1/rooms  (hotelId comes from the owner's hotel)
const createRoom = asyncWrapper(async (req, res) => {
  const hotel = await getOwnerHotel(req.user.id);
  const data = pick(req.body, ROOM_EDITABLE_FIELDS);
  const existingRoom = await Room.findOne({
    where: {
      hotelId: hotel.id,
      roomNumber: req.body.roomNumber,
    },
  });

  if (existingRoom) {
    throw new appError(
      "Room number already exists in your hotel",
      409,
      httpStatusText.FAIL,
    );
  }
  try {
    const room = await Room.create({ ...data, hotelId: hotel.id });
    res
      .status(201)
      .json({ status: httpStatusText.SUCCESS, data: formatRoom(room) });
  } catch (error) {
    rethrowRoomConflict(error);
  }
});

// PATCH /api/v1/rooms/:id
// Only updates the room row; existing bookings keep their own price (rules 5.3 / 5.4)
const updateRoom = asyncWrapper(async (req, res) => {
  const hotel = await getOwnerHotel(req.user.id);
  const room = await getOwnedRoom(req.params.id, hotel.id);

  try {
    await room.update(pick(req.body, ROOM_EDITABLE_FIELDS));
    res
      .status(200)
      .json({ status: httpStatusText.SUCCESS, data: formatRoom(room) });
  } catch (error) {
    rethrowRoomConflict(error);
  }
});

// DELETE /api/v1/rooms/:id
const deleteRoom = asyncWrapper(async (req, res) => {
  const hotel = await getOwnerHotel(req.user.id);
  const room = await getOwnedRoom(req.params.id, hotel.id);

  const activeCount = await Booking.count({
    where: { roomId: room.id, ...activeBookingCondition() },
  });
  if (activeCount > 0) {
    throw new appError(
      "Room has active bookings and cannot be deleted",
      409,
      httpStatusText.FAIL,
    );
  }

  try {
    await room.destroy();
  } catch (error) {
    // Past bookings still reference the room
    if (error.name === "SequelizeForeignKeyConstraintError") {
      throw new appError(
        "Room has booking history; set its status to unAvailable instead",
        409,
        httpStatusText.FAIL,
      );
    }
    throw error;
  }

  res.status(204).send();
});

export default {
  getAllRooms,
  getRoom,
  createRoom,
  updateRoom,
  deleteRoom,
  uploadRoomImage,
  resizeRoomImage,
  checkAvailability,
  checkAvailableRooms,
};
