import { bookings } from "@/lib/bookings";
import { createBookingsWorkbook } from "@/lib/xlsx";

export const runtime = "nodejs";

export async function GET() {
  const workbook = createBookingsWorkbook(bookings);

  return new Response(workbook, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="bookings.xlsx"',
      "Cache-Control": "no-store",
    },
  });
}
