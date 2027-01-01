import User from "./user.model.js";
import Booking from "./booking.model.js";
import Room from "./room.model.js";
import Hotel from "./hotel.model.js";

User.hasMany(Booking, { foreignKey: "userId", onDelete: "RESTRICT" });
Booking.belongsTo(User, { foreignKey: "userId", as: "user" });

Room.hasMany(Booking, {
  foreignKey: "roomId",
  as: "bookings",
  onDelete: "RESTRICT", // a room with booking history cannot be deleted
});
Booking.belongsTo(Room, { foreignKey: "roomId", as: "room" });

User.hasOne(Hotel, {
  foreignKey: "ownerId",
  as: "hotel",
  onDelete: "RESTRICT",
});
Hotel.belongsTo(User, { foreignKey: "ownerId", as: "owner" });

Hotel.hasMany(Room, {
  foreignKey: "hotelId",
  as: "rooms",
  onDelete: "RESTRICT",
});
Room.belongsTo(Hotel, { foreignKey: "hotelId", as: "hotel" });

export { User, Booking, Room, Hotel };
