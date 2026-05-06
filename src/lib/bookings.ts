export type Booking = {
  booking_id: number;
  room_id: string;
  room_type: string;
  date: string;
  time: string;
  user: string;
  guest_name: string;
  timestamp: string;
  status: "confirmed";
};

export type BookingInput = {
  room_id?: string;
  room_type?: string;
  date: string;
  time?: string;
  user?: string;
  guest_name?: string;
};

const roomTypeIds: Record<string, string> = {
  standard: "standard-101",
  deluxe: "deluxe-201",
  suite: "suite-301",
};

export const bookings: Booking[] = [];

// In-memory unique index equivalent to UNIQUE(room_id, date).
const uniqueRoomDateIndex = new Set<string>();

export const normalizeRoomId = (roomTypeOrId: string) => {
  const normalized = roomTypeOrId.trim().toLowerCase();
  return roomTypeIds[normalized] || normalized.replace(/\s+/g, "-");
};

export const listRooms = () => [
  { room_id: "standard-101", type: "Standard", price: "$100/night", capacity: 2, amenities: ["WiFi", "TV"] },
  { room_id: "deluxe-201", type: "Deluxe", price: "$150/night", capacity: 2, amenities: ["WiFi", "TV", "Mini-bar", "Ocean View"] },
  { room_id: "suite-301", type: "Suite", price: "$300/night", capacity: 4, amenities: ["WiFi", "TV", "Mini-bar", "Living Room", "Jacuzzi"] },
];

export const isRoomAvailable = (roomId: string, date: string) => {
  return !uniqueRoomDateIndex.has(`${roomId.trim().toLowerCase()}::${date.trim().toLowerCase()}`);
};

export const createBooking = (input: BookingInput) => {
  const roomSource = input.room_id || input.room_type || "";
  const roomId = normalizeRoomId(roomSource);
  const date = input.date.trim();
  const uniqueKey = `${roomId.toLowerCase()}::${date.toLowerCase()}`;

  if (uniqueRoomDateIndex.has(uniqueKey)) {
    return {
      success: false as const,
      error: "ROOM_ALREADY_BOOKED",
      message: `Room ${roomId} is already booked on ${date}.`,
    };
  }

  const guestName = (input.guest_name || input.user || "Guest").trim();
  const booking: Booking = {
    booking_id: Date.now(),
    room_id: roomId,
    room_type: input.room_type || roomId,
    date,
    time: input.time || "",
    user: guestName,
    guest_name: guestName,
    timestamp: new Date().toISOString(),
    status: "confirmed",
  };

  uniqueRoomDateIndex.add(uniqueKey);
  bookings.push(booking);

  return { success: true as const, booking };
};
