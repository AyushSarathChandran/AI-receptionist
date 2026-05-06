import { NextResponse } from "next/server";
import { bookings } from "@/lib/bookings";

export async function GET() {
  return NextResponse.json(bookings);
}
