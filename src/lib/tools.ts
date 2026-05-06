import { DynamicStructuredTool } from "@langchain/core/tools";
import { z } from "zod";
import { bookings, createBooking, listRooms } from "./bookings";

export { bookings };

export const bookRoomTool = new DynamicStructuredTool({
  name: "book_room",
  description: "Books a room for a guest. Use this tool ONLY when you have extracted all required details: guest_name, date, time, and room_type or room_id.",
  schema: z.object({
    guest_name: z.string().describe("The name of the guest booking the room"),
    date: z.string().describe("The date for the booking, e.g., '2023-12-25' or 'tomorrow'"),
    time: z.string().describe("The time for the booking or check-in"),
    room_type: z.string().describe("The type of room requested (e.g., Standard, Deluxe, Suite)"),
    room_id: z.string().optional().describe("The exact room id if known"),
  }),
  func: async ({ guest_name, date, time, room_type, room_id }) => {
    const result = createBooking({ guest_name, date, time, room_type, room_id });
    if (!result.success) {
      return JSON.stringify(result);
    }
    return JSON.stringify({
      success: true,
      message: `Successfully booked room ${result.booking.room_id} for ${guest_name} on ${date} at ${time}. Booking ID: ${result.booking.booking_id}`,
      booking: result.booking,
    });
  },
});

export const getAvailableRoomsTool = new DynamicStructuredTool({
  name: "get_available_rooms",
  description: "Gets the list of available room types, their prices, and amenities.",
  schema: z.object({}),
  func: async () => {
    return JSON.stringify(listRooms());
  },
});
