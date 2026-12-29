import Stripe from "stripe";
import { Op } from "sequelize";
import { Booking, Room, Hotel } from "../models/index.js";
import { sequelize } from "../config/database.js";
import asyncWrapper from "../middlewares/asyncWrapper.js";
import appError from "../utils/appError.js";
import httpStatusText from "../utils/httpStatusText.js";
import ApiFeatures from "../utils/apiFeatures.js";
import { getTodayInTimezone, calculateNights } from "../utils/dateUtils.js";

const stripe = new Stripe(process.env.STRIPE_SECRET);

/* -------------------------------------------------------------------------- */
/*                                  Constants                                 */
/* -------------------------------------------------------------------------- */

// A pending booking holds its room for this long, measured from `createdAt`.
// Set BOOKING_HOLD_MINUTES in .env (15 by default).
const DEFAULT_BOOKING_HOLD_MINUTES = 15;
const BOOKING_HOLD_MS =
  (Number(process.env.BOOKING_HOLD_MINUTES) > 0
    ? Number(process.env.BOOKING_HOLD_MINUTES)
    : DEFAULT_BOOKING_HOLD_MINUTES) *
  60 *
  1000;

const ROOM_SUMMARY_ATTRIBUTES = [
  "id",
  "mainImage",
  "pricePerNight",
  "type",
  "roomNumber",
];

/* -------------------------------------------------------------------------- */
/*                                   Helpers                                  */
/* -------------------------------------------------------------------------- */

const fail = (message, statusCode) =>
  new appError(message, statusCode, httpStatusText.FAIL);

// A new object every time: Sequelize may mutate include options
const roomInclude = () => ({
  model: Room,
  as: "room",
  attributes: ROOM_SUMMARY_ATTRIBUTES,
});

const findOwnerHotel = (userId) =>
  Hotel.findOne({ where: { ownerId: userId } });

// Loads a booking only if its room belongs to the owner's hotel, otherwise null.
// The hotel is always derived from the authenticated user, never from the client.
const findHotelBooking = async (bookingId, ownerUserId) => {
  const hotel = await findOwnerHotel(ownerUserId);
  if (!hotel) return null;

  return Booking.findOne({
    where: { id: bookingId },
    include: [
      {
        model: Room,
        as: "room",
        where: { hotelId: hotel.id },
        attributes: ["id", "hotelId"],
      },
    ],
  });
};

// Shared listing logic (ApiFeatures) with conditions the client can't override
const listBookings = async (req, res, { forcedWhere = {}, include }) => {
  const apiFeatures = new ApiFeatures(req.query)
    .filter()
    .sort()
    .limitFields()
    .paginate();

  const queryOptions = apiFeatures.getQueryOptions();
  queryOptions.where = { ...queryOptions.where, ...forcedWhere };
  queryOptions.include = include;

  const { count, rows } = await Booking.findAndCountAll(queryOptions);

  const paginationResult = apiFeatures.setPaginationResult(count);

  res.status(200).json({
    results: rows.length,
    paginationResult,
    data: rows,
  });
};

/* -------------------------------------------------------------------------- */
/*                                   Queries                                  */
/* -------------------------------------------------------------------------- */

// GET /api/v1/Bookings            (admin)
const getAllBookings = asyncWrapper(async (req, res) => {
  await listBookings(req, res, {
    forcedWhere: req.filterObj || {},
    include: [roomInclude()],
  });
});

// GET /api/v1/Bookings/my         (the logged-in user's own bookings)
const getMyBookings = asyncWrapper(async (req, res) => {
  await listBookings(req, res, {
    forcedWhere: { userId: req.user.id },
    include: [roomInclude()],
  });
});

// GET /api/v1/Bookings/hotel      (hotel owner: bookings of their hotel's rooms)
const getHotelBookings = asyncWrapper(async (req, res, next) => {
  const hotel = await findOwnerHotel(req.user.id);
  if (!hotel) {
    return next(fail("You have not registered a hotel yet", 404));
  }

  await listBookings(req, res, {
    include: [
      {
        model: Room,
        as: "room",
        where: { hotelId: hotel.id },
        attributes: ROOM_SUMMARY_ATTRIBUTES,
      },
    ],
  });
});

// GET /api/v1/Bookings/:id
// Allowed: the booking's customer, the owner of the room's hotel, or an admin.
// Anyone else gets 404 so the booking's existence is not revealed.
const getBooking = asyncWrapper(async (req, res, next) => {
  const { id } = req.params;
  const { id: userId, role } = req.user;

  let booking = null;
  if (role === "admin") {
    booking = await Booking.findByPk(id);
  } else {
    if (role === "hotel_owner") {
      booking = await findHotelBooking(id, userId);
    }
    // the user's own booking (e.g. made before becoming a hotel owner)
    if (!booking) {
      booking = await Booking.findOne({ where: { id, userId } });
    }
  }

  if (!booking) {
    return next(fail("Booking not found", 404));
  }

  res.status(200).json({ status: httpStatusText.SUCCESS, data: booking });
});

// Get /api/v1/rooms/:id/bookings
const getRoomBookings = asyncWrapper(async (req, res, next) => {
  const { id } = req.params;
  const { from, to } = req.query;

  const room = await Room.findByPk(id);
  if (!room) {
    return next(fail("Room not found", 404));
  }

  const holdCutoff = new Date(Date.now() - BOOKING_HOLD_MS);

  const where = {
    roomId: id,
    [Op.or]: [
      { status: "confirmed" },
      { status: "pending", createdAt: { [Op.gt]: holdCutoff } },
    ],
  };

  if (from && to) {
    where[Op.and] = [
      { checkIn: { [Op.lt]: to } },
      { checkOut: { [Op.gt]: from } },
    ];
  }

  const bookings = await Booking.findAll({
    where,
    attributes: ["id", "checkIn", "checkOut", "status"],
    order: [["checkIn", "ASC"]],
  });

  res.status(200).json({
    status: httpStatusText.SUCCESS,
    results: bookings.length,
    data: bookings,
  });
});

/* -------------------------------------------------------------------------- */
/*                                Create booking                              */
/* -------------------------------------------------------------------------- */

// POST /api/v1/Bookings           (customer only, enforced by the route)
// Input is validated by createBookingValidator (date format, check-out after
// check-in, check-in not in the past). Everything below runs in ONE
// transaction, in this order (BUSINESS_RULES 9.1):
//   1. lock the room row  2. room / hotel / status / capacity checks
//   3. cancel expired pending holds of THIS room
//   4. check overlaps among pending + confirmed  5. insert the booking
const createBooking = asyncWrapper(async (req, res) => {
  const { roomId, checkIn, checkOut, guestsCount } = req.body;
  const userId = req.user.id; // never from the client

  let booking;
  try {
    booking = await sequelize.transaction(async (t) => {
      // 1. Lock the room row alone (FOR UPDATE with an outer join fails in PostgreSQL)
      const room = await Room.findByPk(roomId, {
        transaction: t,
        lock: t.LOCK.UPDATE,
      });
      if (!room) {
        throw fail("There is no room with this ID", 404);
      }

      // 2. Only rooms of approved hotels can be booked. A room of a hidden
      // hotel gets the same 404 as a missing room.
      const hotel = await Hotel.findByPk(room.hotelId, { transaction: t });
      if (!hotel || hotel.status !== "approved") {
        throw fail("There is no room with this ID", 404);
      }

      if (room.status === "maintenance") {
        throw fail("This room is under maintenance at the moment", 400);
      }
      if (room.status !== "available") {
        throw fail("This room is not available for booking", 400);
      }

      if (guestsCount > room.capacity) {
        throw fail(
          `The maximum number of guests in this room is ${room.capacity}`,
          400,
        );
      }

      // 3. Cancel expired pending holds of THIS room only.
      // createdAt is written by the app (Sequelize), so the app clock is used.
      await Booking.update(
        { status: "cancelled" },
        {
          where: {
            roomId,
            status: "pending",
            createdAt: { [Op.lte]: new Date(Date.now() - BOOKING_HOLD_MS) },
          },
          transaction: t,
        },
      );

      // 4. Overlap: existing.checkIn < requested.checkOut AND
      // existing.checkOut > requested.checkIn (same-day turnover is allowed)
      const conflicts = await Booking.count({
        where: {
          roomId,
          status: { [Op.in]: ["pending", "confirmed"] },
          checkIn: { [Op.lt]: checkOut },
          checkOut: { [Op.gt]: checkIn },
        },
        transaction: t,
      });
      if (conflicts > 0) {
        throw fail("This room is already booked for these dates", 409);
      }

      // 5. The price per night already includes tax, so the total is just
      // nights x price. It is calculated here, never taken from the client.
      const nights = calculateNights(checkIn, checkOut);
      const totalPrice =
        Math.round(nights * Number(room.pricePerNight) * 100) / 100;

      return Booking.create(
        {
          userId,
          roomId,
          checkIn,
          checkOut,
          guestsCount,
          totalPrice,
          status: "pending",
        },
        { transaction: t },
      );
    });
  } catch (error) {
    if (error instanceof appError) throw error;

    // The EXCLUDE constraint is the last line of defence (once it exists in the DB)
    if (error.name === "SequelizeExclusionConstraintError") {
      throw fail("This room is already booked for these dates", 409);
    }

    // Unexpected: the global error handler deals with it, and the raw
    // database message must not reach the client.
    throw error;
  }

  res.status(201).json({
    status: httpStatusText.SUCCESS,
    data: booking,
  });
});

/* -------------------------------------------------------------------------- */
/*                                Cancel booking                              */
/* -------------------------------------------------------------------------- */

// PATCH /api/v1/Bookings/:id/cancel
// - the booking's customer or an admin can cancel a PENDING booking
// - confirmed (paid) bookings can't be cancelled until the cancellation and
//   refund rules are defined (BUSINESS_RULES 13)
// - cancellation by the hotel owner is not supported yet
const cancelBooking = asyncWrapper(async (req, res, next) => {
  const { id } = req.params;
  const { id: userId, role } = req.user;

  const booking = await Booking.findByPk(id);

  if (!booking || (role !== "admin" && booking.userId !== userId)) {
    return next(fail("Booking not found", 404));
  }

  if (booking.status === "cancelled") {
    return next(fail("Booking is already cancelled", 400));
  }
  if (booking.status === "confirmed") {
    return next(fail("Confirmed bookings cannot be cancelled yet", 400));
  }

  // Atomic: the payment webhook may confirm this booking at the same moment
  const [updated] = await Booking.update(
    { status: "cancelled" },
    { where: { id, status: "pending" } },
  );
  if (!updated) {
    return next(fail("Booking is no longer pending", 409));
  }

  const cancelled = await Booking.findByPk(id);

  res.status(200).json({ status: httpStatusText.SUCCESS, data: cancelled });
});

/* -------------------------------------------------------------------------- */
/*                              Check-in / Check-out                          */
/* -------------------------------------------------------------------------- */

// PATCH /api/v1/Bookings/:id/check-in     (hotel owner only, own hotel only)
// Allowed for a confirmed booking, once, on or after its check-in date.
const checkInBooking = asyncWrapper(async (req, res, next) => {
  const booking = await findHotelBooking(req.params.id, req.user.id);
  if (!booking) {
    return next(fail("Booking not found", 404));
  }

  if (booking.status !== "confirmed") {
    return next(fail("Only confirmed bookings can be checked in", 400));
  }
  if (booking.checkedInAt) {
    return next(fail("Booking is already checked in", 400));
  }
  if (booking.checkIn > getTodayInTimezone()) {
    return next(
      fail("Check-in is not allowed before the booking's check-in date", 400),
    );
  }

  const [updated] = await Booking.update(
    { checkedInAt: new Date() },
    { where: { id: booking.id, status: "confirmed", checkedInAt: null } },
  );
  if (!updated) {
    return next(fail("Booking is already checked in", 409));
  }

  const result = await Booking.findByPk(booking.id);

  res.status(200).json({ status: httpStatusText.SUCCESS, data: result });
});

// PATCH /api/v1/Bookings/:id/check-out    (hotel owner only, own hotel only)
// Requires a previous check-in, once.
const checkOutBooking = asyncWrapper(async (req, res, next) => {
  const booking = await findHotelBooking(req.params.id, req.user.id);
  if (!booking) {
    return next(fail("Booking not found", 404));
  }

  if (!booking.checkedInAt) {
    return next(fail("The booking must be checked in before check-out", 400));
  }
  if (booking.checkedOutAt) {
    return next(fail("Booking is already checked out", 400));
  }

  const [updated] = await Booking.update(
    { checkedOutAt: new Date() },
    {
      where: {
        id: booking.id,
        checkedInAt: { [Op.ne]: null },
        checkedOutAt: null,
      },
    },
  );
  if (!updated) {
    return next(fail("Booking is already checked out", 409));
  }

  const result = await Booking.findByPk(booking.id);

  res.status(200).json({ status: httpStatusText.SUCCESS, data: result });
});

/* -------------------------------------------------------------------------- */
/*                                   Payment                                  */
/* -------------------------------------------------------------------------- */

// POST /api/v1/Bookings/:id/checkout-session
const checkoutSession = asyncWrapper(async (req, res, next) => {
  const { id } = req.params;

  const booking = await Booking.findByPk(id);
  if (!booking || booking.userId !== req.user.id) {
    return next(fail("Booking not found", 404));
  }
  if (booking.status !== "pending") {
    return next(fail("Booking is not pending payment", 400));
  }
  if (Date.now() - new Date(booking.createdAt).getTime() > BOOKING_HOLD_MS) {
    return next(fail("Booking hold expired, please create a new booking", 400));
  }

  const clientUrl = String(process.env.CLIENT_URL || "").replace(/\/$/, "");

  const session = await stripe.checkout.sessions.create({
    line_items: [
      {
        price_data: {
          currency: "usd",
          product_data: {
            name: "Card Checkout",
          },
          // totalPrice already includes tax
          unit_amount: Math.round(Number(booking.totalPrice) * 100),
        },
        quantity: 1,
      },
    ],
    mode: "payment",
    success_url: `${clientUrl}/bookings/${booking.id}`,
    cancel_url: `${clientUrl}/checkout`,
    customer_email: req.user.email,
    client_reference_id: booking.id.toString(),
  });
  console.log({
    sessionId: session.id,
    clientReferenceId: session.client_reference_id,
  });
  res.status(200).json({
    status: httpStatusText.SUCCESS,
    session: session.url,
  });
});

// Confirms a booking after a verified successful payment.
// Late payments are NOT confirmed: they are only logged for now (the refund
// flow is not implemented yet) and Stripe still gets a 200 so it stops retrying.
const handleCheckoutCompleted = async (session) => {
  if (session.payment_status !== "paid") {
    console.log("Session completed but payment not yet confirmed");
    return;
  }
  console.log("----------------------------------------------");
  console.log({
    sessionId: session.id,
    clientReferenceId: session.client_reference_id,
    paymentStatus: session.payment_status,
  });
  console.log("----------------------------------------------");
  const bookingId = session.client_reference_id;
  if (!bookingId) {
    console.error("No client_reference_id found in session");
    return;
  }

  const logLatePayment = (reason) =>
    console.error(
      `LATE PAYMENT - needs a manual refund: ${reason} ` +
        `(bookingId=${bookingId}, sessionId=${session.id}, ` +
        `paymentIntent=${session.payment_intent}, ` +
        `amount=${session.amount_total} ${session.currency})`,
    );

  await sequelize.transaction(async (t) => {
    const found = await Booking.findByPk(bookingId, { transaction: t });
    if (!found) {
      console.error(`Booking ${bookingId} not found for a paid session`);
      return;
    }

    // Same locking strategy as booking creation: room first, then the booking
    await Room.findByPk(found.roomId, {
      transaction: t,
      lock: t.LOCK.UPDATE,
    });
    const booking = await Booking.findByPk(bookingId, {
      transaction: t,
      lock: t.LOCK.UPDATE,
    });

    // Idempotent: Stripe retries notifications
    if (booking.isPaid) return;

    const holdIsValid =
      Date.now() - new Date(booking.createdAt).getTime() <= BOOKING_HOLD_MS;

    if (booking.status !== "pending" || !holdIsValid) {
      logLatePayment(
        booking.status !== "pending"
          ? `booking is ${booking.status}`
          : "hold period expired",
      );
      return;
    }

    const conflictingConfirmed = await Booking.count({
      where: {
        id: { [Op.ne]: booking.id },
        roomId: booking.roomId,
        status: "confirmed",
        checkIn: { [Op.lt]: booking.checkOut },
        checkOut: { [Op.gt]: booking.checkIn },
      },
      transaction: t,
    });
    if (conflictingConfirmed > 0) {
      logLatePayment("another confirmed booking overlaps these dates");
      return;
    }

    await booking.update(
      {
        status: "confirmed",
        isPaid: true,
        paidAt: new Date(),
        sessionId: session.id,
        paymentIntentId: session.payment_intent,
      },
      { transaction: t },
    );
  });
};

const handleChargeRefunded = async (charge) => {
  const booking = await Booking.findOne({
    where: {
      paymentIntentId: charge.payment_intent,
    },
  });
  if (!booking) {
    console.error("Booking not found for this refund!");
    return;
  }
  // Check if the request is duplicated
  if (booking.isRefunded) return;

  // Modify booking
  booking.isRefunded = true;
  booking.refundedAt = new Date();
  booking.status = "cancelled";
  booking.paymentIntentId = charge.payment_intent;
  await booking.save();
};

// POST /webhook-checkout (raw body, registered before express.json)
const webhookCheckout = asyncWrapper(async (req, res) => {
  console.log("🔥 WEBHOOK RECEIVED");
  const sig = req.headers["stripe-signature"];

  if (typeof sig !== "string") {
    return res.status(400).send("Missing stripe-signature header");
  }

  let event;
  try {
    event = stripe.webhooks.constructEvent(
      req.body,
      sig,
      process.env.STRIPE_WEBHOOK_SECRET,
    );
  } catch (err) {
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  try {
    switch (event.type) {
      case "checkout.session.completed":
        await handleCheckoutCompleted(event.data.object);
        break;
      case "charge.refunded":
        await handleChargeRefunded(event.data.object);
        break;
      default:
        // Ignore event types we don't handle
        break;
    }
  } catch (e) {
    console.error("Webhook processing failed:", e);
    // 500 makes Stripe retry later
    return res.status(500).json({ error: "Webhook failed" });
  }

  res.status(200).json({ received: true });
});

export default {
  getAllBookings,
  getMyBookings,
  getHotelBookings,
  getBooking,
  getRoomBookings,
  createBooking,
  cancelBooking,
  checkInBooking,
  checkOutBooking,
  checkoutSession,
  webhookCheckout,
};
