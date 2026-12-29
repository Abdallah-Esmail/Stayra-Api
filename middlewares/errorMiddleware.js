import appError from "../utils/appError.js";
import httpStatusText from "../utils/httpStatusText.js";

const sendErrorForDev = (err, res) =>
  res.status(err.statusCode || 500).json({
    status: err.statusText || httpStatusText.ERROR,
    code: err.statusCode || 500,
    message: err.message,
    stack: err.stack,
  });

const sendErrorForProd = (err, res) =>
  res.status(err.statusCode || 500).json({
    status: err.statusText || httpStatusText.ERROR,
    message: err.message,
  });

// Convert any library/database error to an appError with the right status code
const normalizeError = (err) => {
  // Already handled by the project
  if (err.statusCode) return err;

  const dbMessages = [
    err.original?.message,
    err.parent?.message,
    ...(err.original?.errors || []).map((e) => e.message),
    ...(err.parent?.errors || []).map((e) => e.message),
  ]
    .filter(Boolean)
    .join(" ");

  switch (true) {
    case err.name === "JsonWebTokenError":
      return new appError(
        "Invalid token, Please login again",
        401,
        httpStatusText.ERROR,
      );
    case err.name === "TokenExpiredError":
      return new appError(
        "Expired token, Please login again",
        401,
        httpStatusText.ERROR,
      );
    case dbMessages.includes("overlap with an existing active booking"):
    case err.name === "SequelizeExclusionConstraintError":
      return new appError(
        "This room is already booked for these dates",
        409,
        httpStatusText.FAIL,
      );
    case err.name === "SequelizeUniqueConstraintError":
      return new appError(
        `This ${err.errors?.[0]?.path || "value"} is already in use`,
        409,
        httpStatusText.FAIL,
      );
    case err.name === "SequelizeValidationError":
      return new appError(
        err.errors.map((e) => e.message).join(", "),
        400,
        httpStatusText.FAIL,
      );
    case err.name === "SequelizeForeignKeyConstraintError":
      return new appError(
        "Invalid reference to a related record",
        400,
        httpStatusText.FAIL,
      );
    case err.parent?.code === "22P02":
      return new appError("Invalid ID format", 400, httpStatusText.FAIL);
    default:
      return err;
  }
};

const globalError = (err, req, res, next) => {
  err = normalizeError(err);

  if (process.env.NODE_ENV === "development") {
    sendErrorForDev(err, res);
  } else {
    sendErrorForProd(err, res);
  }
};

export default globalError;
