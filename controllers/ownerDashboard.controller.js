import { Op } from "sequelize";
import { sequelize } from "../config/database.js";
import { Booking, Room, Hotel, User } from "../models/index.js";
import asyncWrapper from "../middlewares/asyncWrapper.js";
import httpStatusText from "../utils/httpStatusText.js";
import appError from "../utils/appError.js";
import { getTodayInTimezone } from "../utils/dateUtils.js";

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

const DAY_MS = 24 * 60 * 60 * 1000;
const DASHBOARD_TIMEZONE = process.env.DASHBOARD_TIMEZONE || "Africa/Cairo";

const WEEK_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTH_LABELS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const DEFAULT_RECENT_LIMIT = 5;
const MAX_RECENT_LIMIT = 20;

/* -------------------------------------------------------------------------- */
/*                                   Helpers                                  */
/* -------------------------------------------------------------------------- */

const fail = (message, statusCode) =>
  new appError(message, statusCode, httpStatusText.FAIL);

const toDateString = (date) => date.toISOString().slice(0, 10);
const toMoney = (value) => Math.round(Number(value || 0) * 100) / 100;

// Bookings of the owner's hotel only. `Bookings` has no hotelId column, so
// every query is limited to the ids of the owner's rooms.
const roomScope = (req) => ({ roomId: { [Op.in]: req.roomIds } });

// A booking blocks a room while it is confirmed, or pending with a valid hold
const activeBookingFilter = (holdCutoff) => ({
  [Op.or]: [
    { status: "confirmed" },
    { status: "pending", createdAt: { [Op.gt]: holdCutoff } },
  ],
});

// The alias of the existing Booking -> User association (the default alias is
// the model name when the association has no `as`)
const getUserAssociationAlias = () => {
  const entry = Object.entries(Booking.associations || {}).find(
    ([, association]) => association.target === User,
  );
  if (!entry) {
    throw fail("Booking to User association is not defined", 500);
  }
  return entry[0];
};

// Classifies every room of the hotel into exactly ONE state, so the numbers
// always add up to totalRooms. Priority:
//   occupied > maintenance / unAvailable > reserved > held > available
//   occupied : checked in and not checked out yet
//   reserved : confirmed booking covering today, guest not arrived yet
//   held     : pending booking with a valid hold covering today
//   available: status `available` and none of the above
// These values are computed for the response only, nothing is stored.
const classifyRooms = async (req, today, holdCutoff) => {
  const counts = {
    totalRooms: req.rooms.length,
    available: 0,
    occupied: 0,
    reserved: 0,
    held: 0,
    maintenance: 0,
    unAvailable: 0,
  };
  if (req.rooms.length === 0) return counts;

  const [occupiedRows, coveringRows] = await Promise.all([
    Booking.findAll({
      attributes: ["roomId"],
      where: {
        ...roomScope(req),
        checkedInAt: { [Op.ne]: null },
        checkedOutAt: null,
      },
      raw: true,
    }),
    // Bookings covering today whose guest has not left. DATEONLY columns are
    // compared with a plain "YYYY-MM-DD" string.
    Booking.findAll({
      attributes: ["roomId", "status"],
      where: {
        ...roomScope(req),
        checkedOutAt: null,
        checkIn: { [Op.lte]: today },
        checkOut: { [Op.gt]: today },
        ...activeBookingFilter(holdCutoff),
      },
      raw: true,
    }),
  ]);

  const occupiedIds = new Set(occupiedRows.map((row) => row.roomId));
  const confirmedIds = new Set(
    coveringRows.filter((r) => r.status === "confirmed").map((r) => r.roomId),
  );
  const heldIds = new Set(
    coveringRows.filter((r) => r.status === "pending").map((r) => r.roomId),
  );

  req.rooms.forEach((room) => {
    if (occupiedIds.has(room.id)) counts.occupied += 1;
    else if (room.status === "maintenance") counts.maintenance += 1;
    else if (room.status === "unAvailable") counts.unAvailable += 1;
    else if (confirmedIds.has(room.id)) counts.reserved += 1;
    else if (heldIds.has(room.id)) counts.held += 1;
    else counts.available += 1;
  });

  return counts;
};

/* -------------------------------------------------------------------------- */
/*                         Owner scope (runs on every route)                  */
/* -------------------------------------------------------------------------- */

// The hotel is always found from the authenticated user, never from the
// client. Its room ids are loaded once and reused by every query.
const attachOwnerScope = asyncWrapper(async (req, res, next) => {
  const hotel = await Hotel.findOne({
    where: { ownerId: req.user.id },
    attributes: ["id", "name"],
  });
  if (!hotel) {
    return next(fail("You have not registered a hotel yet", 404));
  }

  const rooms = await Room.findAll({
    where: { hotelId: hotel.id },
    attributes: ["id", "status"],
    raw: true,
  });

  req.ownerHotel = hotel;
  req.rooms = rooms;
  req.roomIds = rooms.map((room) => room.id);
  next();
});

/* -------------------------------------------------------------------------- */
/*                                    Stats                                   */
/* -------------------------------------------------------------------------- */

// GET /api/v1/owner-dashboard/stats
const getStatsCards = asyncWrapper(async (req, res) => {
  const now = new Date();
  const holdCutoff = new Date(now.getTime() - BOOKING_HOLD_MS);
  const yearAgo = new Date(now.getTime() - 365 * DAY_MS);
  const today = getTodayInTimezone();

  let data = {
    totalRooms: 0,
    availableRooms: 0,
    totalBookings: 0,
    pendingBookings: 0,
    totalRevenue: 0,
    checkInsLast365Days: 0,
    checkOutsLast365Days: 0,
  };

  if (req.roomIds.length > 0) {
    const [
      roomCounts,
      totalBookings,
      pendingBookings,
      totalRevenue,
      checkIns,
      checkOuts,
    ] = await Promise.all([
      classifyRooms(req, today, holdCutoff),
      Booking.count({ where: { ...roomScope(req), status: "confirmed" } }),
      // Expired holds are only cancelled lazily, so ignore stale pending rows
      Booking.count({
        where: {
          ...roomScope(req),
          status: "pending",
          createdAt: { [Op.gt]: holdCutoff },
        },
      }),
      // Paid bookings, refunds are ignored
      Booking.sum("totalPrice", {
        where: { ...roomScope(req), isPaid: true },
      }),
      Booking.count({
        where: {
          ...roomScope(req),
          checkedInAt: { [Op.between]: [yearAgo, now] },
        },
      }),
      Booking.count({
        where: {
          ...roomScope(req),
          checkedOutAt: { [Op.between]: [yearAgo, now] },
        },
      }),
    ]);

    data = {
      totalRooms: roomCounts.totalRooms,
      availableRooms: roomCounts.available,
      totalBookings,
      pendingBookings,
      totalRevenue: toMoney(totalRevenue),
      checkInsLast365Days: checkIns,
      checkOutsLast365Days: checkOuts,
    };
  }

  res.status(200).json({ status: httpStatusText.SUCCESS, data });
});

/* -------------------------------------------------------------------------- */
/*                               Room availability                            */
/* -------------------------------------------------------------------------- */

// GET /api/v1/owner-dashboard/room-availability
const getRoomAvailability = asyncWrapper(async (req, res) => {
  const today = getTodayInTimezone();
  const holdCutoff = new Date(Date.now() - BOOKING_HOLD_MS);

  const counts = await classifyRooms(req, today, holdCutoff);

  // Occupancy is calculated on rooms that can be operated only
  const operableRooms =
    counts.totalRooms - counts.maintenance - counts.unAvailable;
  const occupancyRate =
    operableRooms > 0
      ? Math.round((counts.occupied / operableRooms) * 10000) / 100
      : 0;

  res.status(200).json({
    status: httpStatusText.SUCCESS,
    data: {
      date: today,
      totalRooms: counts.totalRooms,
      available: counts.available,
      occupied: counts.occupied,
      reserved: counts.reserved,
      held: counts.held,
      maintenance: counts.maintenance,
      unAvailable: counts.unAvailable,
      occupancyRate,
    },
  });
});

/* -------------------------------------------------------------------------- */
/*                                Bookings chart                              */
/* -------------------------------------------------------------------------- */

// GET /api/v1/owner-dashboard/bookings-chart?period=week|month|year
// Confirmed bookings only, counted by the day/month they were created
// (period is validated by the route validator)
const getBookingsChart = asyncWrapper(async (req, res) => {
  const { period = "week" } = req.query;

  // Calendar arithmetic is done on plain dates (UTC used only as a calendar)
  const [year, month, day] = getTodayInTimezone().split("-").map(Number);
  const today = new Date(Date.UTC(year, month - 1, day));

  let start;
  let end;
  let labels;
  let part;

  if (period === "week") {
    // Monday to Sunday
    start = new Date(today);
    start.setUTCDate(today.getUTCDate() - ((today.getUTCDay() + 6) % 7));
    end = new Date(start);
    end.setUTCDate(start.getUTCDate() + 7);
    labels = WEEK_LABELS;
    part = "ISODOW"; // 1 = Monday ... 7 = Sunday
  } else if (period === "month") {
    start = new Date(Date.UTC(year, month - 1, 1));
    end = new Date(Date.UTC(year, month, 1));
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    labels = Array.from({ length: daysInMonth }, (_, i) => String(i + 1));
    part = "DAY";
  } else {
    start = new Date(Date.UTC(year, 0, 1));
    end = new Date(Date.UTC(year + 1, 0, 1));
    labels = MONTH_LABELS;
    part = "MONTH";
  }

  const counts = {};

  if (req.roomIds.length > 0) {
    // Real column name converted to the dashboard timezone
    const createdAtColumn = Booking.getAttributes().createdAt.field;
    const localCreatedAt = `("${createdAtColumn}" AT TIME ZONE ${sequelize.escape(
      DASHBOARD_TIMEZONE,
    )})`;

    const rows = await Booking.findAll({
      attributes: [
        [
          sequelize.literal(`EXTRACT(${part} FROM ${localCreatedAt})::int`),
          "bucket",
        ],
        [sequelize.fn("COUNT", sequelize.literal("*")), "count"],
      ],
      where: {
        [Op.and]: [
          roomScope(req),
          { status: "confirmed" },
          sequelize.literal(
            `${localCreatedAt} >= ${sequelize.escape(
              toDateString(start),
            )} AND ${localCreatedAt} < ${sequelize.escape(toDateString(end))}`,
          ),
        ],
      },
      group: ["bucket"],
      raw: true,
    });

    rows.forEach((row) => {
      counts[row.bucket] = Number(row.count);
    });
  }

  // Fill empty days/months with zero
  const chartData = labels.map((label, i) => ({
    label,
    count: counts[i + 1] || 0,
  }));
  const totalBookings = chartData.reduce((sum, item) => sum + item.count, 0);

  res.status(200).json({
    status: httpStatusText.SUCCESS,
    data: { totalBookings, period, chartData },
  });
});

/* -------------------------------------------------------------------------- */
/*                                Revenue chart                               */
/* -------------------------------------------------------------------------- */

// GET /api/v1/owner-dashboard/revenue-chart?period=7days|30days|12months
// Revenue = totalPrice of paid bookings (already includes tax), grouped by the
// day/month of payment. Refunds are ignored, so `refunds` is always 0 and
// `netRevenue` equals `grossPayments` (the fields are kept for the UI).
const getRevenueChart = asyncWrapper(async (req, res) => {
  const { period = "7days" } = req.query;

  // Calendar arithmetic is done on plain dates (UTC used only as a calendar)
  const [year, month, day] = getTodayInTimezone().split("-").map(Number);

  // Build every bucket up front so empty days/months come back as zero
  const buckets = [];
  let start;
  let end;
  let bucketFormat;

  if (period === "12months") {
    // Current month and the 11 before it
    start = new Date(Date.UTC(year, month - 1 - 11, 1));
    end = new Date(Date.UTC(year, month, 1));
    bucketFormat = "YYYY-MM";
    for (let i = 0; i < 12; i += 1) {
      const d = new Date(Date.UTC(year, month - 1 - 11 + i, 1));
      buckets.push({
        key: toDateString(d).slice(0, 7),
        date: toDateString(d).slice(0, 7),
        label: `${MONTH_LABELS[d.getUTCMonth()]} ${d.getUTCFullYear()}`,
      });
    }
  } else {
    // Last 7 or 30 days, including today
    const days = period === "7days" ? 7 : 30;
    start = new Date(Date.UTC(year, month - 1, day - (days - 1)));
    end = new Date(Date.UTC(year, month - 1, day + 1));
    bucketFormat = "YYYY-MM-DD";
    for (let i = 0; i < days; i += 1) {
      const d = new Date(
        Date.UTC(
          start.getUTCFullYear(),
          start.getUTCMonth(),
          start.getUTCDate() + i,
        ),
      );
      buckets.push({
        key: toDateString(d),
        date: toDateString(d),
        label: `${MONTH_LABELS[d.getUTCMonth()]} ${d.getUTCDate()}`,
      });
    }
  }

  const payments = {};

  if (req.roomIds.length > 0) {
    const { totalPrice, paidAt } = Booking.getAttributes();
    const local = `("${paidAt.field}" AT TIME ZONE ${sequelize.escape(
      DASHBOARD_TIMEZONE,
    )})`;

    const rows = await Booking.findAll({
      attributes: [
        [
          sequelize.literal(
            `to_char(${local}, ${sequelize.escape(bucketFormat)})`,
          ),
          "bucket",
        ],
        [sequelize.literal(`SUM("${totalPrice.field}")`), "amount"],
      ],
      where: {
        [Op.and]: [
          roomScope(req),
          { isPaid: true },
          sequelize.literal(
            `${local} >= ${sequelize.escape(
              toDateString(start),
            )} AND ${local} < ${sequelize.escape(toDateString(end))}`,
          ),
        ],
      },
      group: ["bucket"],
      raw: true,
    });

    rows.forEach((row) => {
      payments[row.bucket] = toMoney(row.amount);
    });
  }

  const chartData = buckets.map(({ key, date, label }) => {
    const grossPayments = payments[key] || 0;
    return {
      label,
      date,
      grossPayments,
      refunds: 0,
      netRevenue: grossPayments,
    };
  });

  const grossPayments = toMoney(
    chartData.reduce((sum, item) => sum + item.grossPayments, 0),
  );

  res.status(200).json({
    status: httpStatusText.SUCCESS,
    data: {
      period,
      grossPayments,
      refunds: 0,
      netRevenue: grossPayments,
      chartData,
    },
  });
});

/* -------------------------------------------------------------------------- */
/*                               Recent bookings                              */
/* -------------------------------------------------------------------------- */

// GET /api/v1/owner-dashboard/recent-bookings?limit=5
// Latest confirmed bookings and pending bookings with a valid hold.
// Only the fields the UI needs: no email, no phone.
const getRecentBookings = asyncWrapper(async (req, res) => {
  const requested = Number.parseInt(req.query.limit, 10);
  const limit = Math.min(
    Math.max(Number.isNaN(requested) ? DEFAULT_RECENT_LIMIT : requested, 1),
    MAX_RECENT_LIMIT,
  );

  let data = [];

  if (req.roomIds.length > 0) {
    const holdCutoff = new Date(Date.now() - BOOKING_HOLD_MS);
    const userAlias = getUserAssociationAlias();

    const bookings = await Booking.findAll({
      attributes: ["id", "checkIn", "checkOut", "totalPrice", "status"],
      where: { ...roomScope(req), ...activeBookingFilter(holdCutoff) },
      include: [
        { model: Room, as: "room", attributes: ["roomNumber", "type"] },
        {
          model: User,
          as: userAlias,
          attributes: ["firstName", "lastName"],
        },
      ],
      order: [["createdAt", "DESC"]],
      limit,
    });

    data = bookings.map((booking) => {
      const user = booking[userAlias];
      return {
        id: booking.id,
        customer: [user?.firstName, user?.lastName].filter(Boolean).join(" "),
        room: {
          roomNumber: booking.room?.roomNumber,
          type: booking.room?.type,
        },
        checkIn: booking.checkIn,
        checkOut: booking.checkOut,
        amount: toMoney(booking.totalPrice),
        status: booking.status,
      };
    });
  }

  res.status(200).json({
    status: httpStatusText.SUCCESS,
    results: data.length,
    data,
  });
});

export default {
  attachOwnerScope,
  getStatsCards,
  getRoomAvailability,
  getBookingsChart,
  getRevenueChart,
  getRecentBookings,
};
